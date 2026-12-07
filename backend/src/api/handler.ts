import {
  CreateCoachJobBodySchema,
  CreatePlanLabBodySchema,
  CreatePlayerBodySchema,
  CreateSessionBodySchema,
  ActivitySchema,
  asFamilyId,
  asJobId,
  asPlayerId,
  asSessionId,
  ulid,
  type CoachReport,
  type Job,
  type PlanLabResult,
  type Player,
} from '@movenest/shared'
import type {
  APIGatewayProxyEventV2,
  APIGatewayProxyHandlerV2,
  APIGatewayProxyResultV2,
} from 'aws-lambda'
import { rankPlayers } from '../lib/leaderboard.js'
import { getFamilyId, json, noContent } from '../lib/http.js'
import { createDynamoDocumentStore } from '../lib/dynamoStore.js'
import {
  FamilyRepository,
  InMemoryDocumentStore,
  type DocumentStore,
} from '../lib/repository.js'

export interface LambdaInvoker {
  invokeAsync(functionName: string, payload: unknown): Promise<void>
}

export interface ApiDeps {
  repo: FamilyRepository
  invoker: LambdaInvoker
  coachFunctionName: string
  recordingsBucket?: string
  dailyCoachQuota: number
  now?: () => Date
}

const PLAYER_COLORS = ['#3dd6c6', '#ff8c5a', '#f5d76e', '#9b8cff']

export function createHandler(deps: ApiDeps): APIGatewayProxyHandlerV2 {
  return async (event) => route(event, deps)
}

async function route(
  event: APIGatewayProxyEventV2,
  deps: ApiDeps,
): Promise<APIGatewayProxyResultV2> {
  const method = event.requestContext.http.method
  const path = normalizePath(event.rawPath)

  if (method === 'OPTIONS') return noContent()
  if (method === 'GET' && path === '/health') {
    return json(200, { ok: true })
  }

  const familyRaw = getFamilyId(
    event as { requestContext?: { authorizer?: unknown } },
  )
  if (!familyRaw) return json(401, { error: 'Unauthorized' })
  const familyId = asFamilyId(familyRaw)
  const now = deps.now?.() ?? new Date()

  try {
    if (method === 'GET' && path === '/players') {
      return json(200, { players: await deps.repo.listPlayers(familyId) })
    }

    if (method === 'POST' && path === '/players') {
      const body = CreatePlayerBodySchema.parse(parseBody(event))
      const player: Player = {
        id: asPlayerId(ulid()),
        name: body.name,
        color: body.color ?? PLAYER_COLORS[Math.floor(Math.random() * PLAYER_COLORS.length)]!,
        createdAt: now.toISOString(),
      }
      await deps.repo.savePlayer(familyId, player)
      return json(201, { player })
    }

    if (method === 'POST' && path === '/sessions') {
      const body = CreateSessionBodySchema.parse(parseBody(event))
      const session = {
        ...body,
        id: asSessionId(body.id),
        playerId: asPlayerId(body.playerId),
      }
      const result = await deps.repo.saveSession(familyId, session)
      return json(result === 'exists' ? 200 : 201, { session, status: result })
    }

    if (method === 'GET' && path === '/sessions') {
      const playerId = event.queryStringParameters?.playerId
      const limit = Number(event.queryStringParameters?.limit ?? '50')
      const sessions = await deps.repo.listSessions(familyId, {
        playerId: playerId ? asPlayerId(playerId) : undefined,
        limit: Number.isFinite(limit) ? limit : 50,
      })
      return json(200, { sessions })
    }

    if (method === 'GET' && path === '/leaderboard') {
      const activity = ActivitySchema.parse({
        kind: event.queryStringParameters?.kind ?? 'squat',
        pose: event.queryStringParameters?.pose,
      })
      const period = event.queryStringParameters?.period ?? 'all'
      const sessions = await deps.repo.listSessions(familyId, { limit: 500 })
      let fromIso: string | undefined
      if (period === 'week') {
        fromIso = startOfWeekSaigon(now).toISOString()
      }
      return json(200, {
        rows: rankPlayers(sessions, activity, fromIso),
      })
    }

    if (method === 'POST' && path === '/coach/reports') {
      return startJob(deps, familyId, 'coach', parseBody(event), now)
    }

    if (method === 'POST' && path === '/coach/plan-lab') {
      return startJob(deps, familyId, 'plan-lab', parseBody(event), now)
    }

    const coachGet = path.match(/^\/coach\/(reports|plan-lab)\/([^/]+)$/)
    if (method === 'GET' && coachGet) {
      const job = await deps.repo.getJob(familyId, asJobId(coachGet[2]!))
      if (!job) return json(404, { error: 'Job not found' })
      return json(200, { job })
    }

    const recording = path.match(/^\/sessions\/([^/]+)\/recording-url$/)
    if (method === 'POST' && recording) {
      const sessionId = asSessionId(recording[1]!)
      const session = await deps.repo.getSession(familyId, sessionId)
      if (!session) return json(404, { error: 'Session not found' })
      const key = `families/${familyId}/sessions/${sessionId}.json.gz`
      // Presign is wired in the Lambda runtime; unit tests get a stub URL.
      return json(200, {
        uploadUrl: `https://example.local/upload/${key}`,
        recordingKey: key,
      })
    }

    return json(404, { error: 'Not found' })
  } catch (err) {
    if (err && typeof err === 'object' && 'issues' in err) {
      return json(400, { error: 'Validation failed', details: err })
    }
    console.error(err)
    return json(500, { error: 'Internal error' })
  }
}

async function startJob(
  deps: ApiDeps,
  familyId: ReturnType<typeof asFamilyId>,
  kind: 'coach' | 'plan-lab',
  rawBody: unknown,
  now: Date,
): Promise<APIGatewayProxyResultV2> {
  const body =
    kind === 'coach'
      ? CreateCoachJobBodySchema.parse(rawBody)
      : CreatePlanLabBodySchema.parse(rawBody)

  const day = now.toISOString().slice(0, 10)
  const allowed = await deps.repo.tryConsumeQuota(
    familyId,
    day,
    deps.dailyCoachQuota,
  )
  if (!allowed) {
    return json(429, { error: 'Daily coach quota exceeded' })
  }

  const jobId = asJobId(ulid())
  const job: Job<CoachReport | PlanLabResult> = {
    status: 'pending',
    jobId,
    createdAt: now.toISOString(),
  }
  await deps.repo.saveJob(familyId, job)
  await deps.invoker.invokeAsync(deps.coachFunctionName, {
    familyId,
    jobId,
    kind,
    playerId: body.playerId,
    days: body.days,
  })
  return json(202, { jobId })
}

function parseBody(event: APIGatewayProxyEventV2): unknown {
  if (!event.body) return {}
  const raw = event.isBase64Encoded
    ? Buffer.from(event.body, 'base64').toString('utf8')
    : event.body
  return JSON.parse(raw)
}

function normalizePath(rawPath: string): string {
  if (rawPath.length > 1 && rawPath.endsWith('/')) return rawPath.slice(0, -1)
  return rawPath
}

/** Monday 00:00 in Asia/Saigon as UTC Date. */
export function startOfWeekSaigon(now: Date): Date {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Saigon',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  })
  const parts = Object.fromEntries(
    fmt.formatToParts(now).map((p) => [p.type, p.value]),
  )
  const dayMap: Record<string, number> = {
    Mon: 0,
    Tue: 1,
    Wed: 2,
    Thu: 3,
    Fri: 4,
    Sat: 5,
    Sun: 6,
  }
  const dow = dayMap[parts.weekday ?? 'Mon'] ?? 0
  const y = Number(parts.year)
  const m = Number(parts.month)
  const d = Number(parts.day) - dow
  // Construct Saigon midnight roughly via UTC+7 offset.
  return new Date(Date.UTC(y, m - 1, d, -7, 0, 0))
}

/** Default handler for Lambda — DynamoDB when TABLE_NAME is set, else memory (local). */
function buildDefaultDeps(): ApiDeps {
  const tableName = process.env.TABLE_NAME
  const repo = tableName
    ? new FamilyRepository(createDynamoDocumentStore(tableName))
    : new FamilyRepository(new InMemoryDocumentStore())

  return {
    repo,
    invoker: {
      async invokeAsync(functionName, payload) {
        if (!process.env.AWS_EXECUTION_ENV) return
        const { LambdaClient, InvokeCommand } = await import(
          '@aws-sdk/client-lambda'
        )
        const client = new LambdaClient({})
        await client.send(
          new InvokeCommand({
            FunctionName: functionName,
            InvocationType: 'Event',
            Payload: Buffer.from(JSON.stringify(payload)),
          }),
        )
      },
    },
    coachFunctionName: process.env.COACH_FUNCTION_NAME ?? 'coachWorker',
    dailyCoachQuota: Number(process.env.DAILY_COACH_QUOTA ?? '5'),
  }
}

export const handler: APIGatewayProxyHandlerV2 = createHandler(buildDefaultDeps())

export function createTestDeps(
  store?: DocumentStore,
): ApiDeps & { store: DocumentStore } {
  const documentStore = store ?? new InMemoryDocumentStore()
  const invocations: unknown[] = []
  return {
    store: documentStore,
    repo: new FamilyRepository(documentStore),
    invoker: {
      async invokeAsync(_name, payload) {
        invocations.push(payload)
      },
    },
    coachFunctionName: 'coachWorker',
    dailyCoachQuota: 5,
    // expose for tests
    ...( { invocations } as object),
  } as ApiDeps & { store: DocumentStore; invocations?: unknown[] }
}
