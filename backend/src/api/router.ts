import {
  ActivitySchema,
  CreateCoachJobBodySchema,
  CreatePlanLabBodySchema,
  CreatePlayerBodySchema,
  CreateSessionBodySchema,
  MAX_RECORDING_BYTES,
  activityFromKey,
  activityKey,
  activityRankRules,
  asFamilyId,
  asJobId,
  asMatchId,
  asPlayerId,
  asSessionId,
  isActivityKey,
  MatchRecordSchema,
  ulid,
  type MatchRecord,
  type Activity,
  type ActivityKey,
  type FamilyId,
  type Player,
  type SessionResult,
} from '@movenest/shared'
import type { APIGatewayProxyEventV2 } from 'aws-lambda'
import { z } from 'zod'
import {
  HttpError,
  getFamilyId,
  json,
  parseJsonBody,
  parseWith,
  type ApiResult,
} from '../lib/http.js'
import { publicJob, type CoachJob, type CoachJobKind, type CoachWorkerEvent } from '../lib/jobs.js'
import { rankPlayers } from '../lib/leaderboard.js'
import {
  RECORDING_UPLOAD_HEADERS,
  RECORDING_URL_TTL_SECONDS,
  recordingKey,
} from '../lib/recordings.js'
import type { FamilyRepository, PairFailure } from '../lib/repository.js'
import { saigonDay, saigonWeekStartMs } from '../lib/time.js'
import { isFamilyRoute, isPairRoute, type FamilyRouteKey } from './routes.js'

export interface ApiMetricsSink {
  sessionsSaved?(count: number): void
  playMix?(family: string): void
  clientFps?(tier: 'gpu' | 'cpu', fps: number): void
  pairingStarted?(): void
  pairingConnected?(): void
  quotaRejected?(): void
}

export interface ApiDeps {
  repo: FamilyRepository
  /** Fire-and-forget start of coachWorker (Lambda async invoke in production). */
  invokeWorker: (event: CoachWorkerEvent) => Promise<void>
  /** Presigned S3 PUT URL for a recordings key. */
  presignRecordingPut: (key: string) => Promise<string>
  /** Presigned S3 GET URL for replaying a recording. */
  presignRecordingGet: (key: string) => Promise<string>
  dailyCoachQuota: number
  now: () => number
  metrics?: ApiMetricsSink
}

interface FamilyRequest {
  familyId: FamilyId
  body: unknown
  query: Record<string, string | undefined>
  params: Record<string, string | undefined>
  nowMs: number
}

type FamilyHandler = (req: FamilyRequest, deps: ApiDeps) => Promise<ApiResult>

const PLAYER_COLORS = ['#3dd6c6', '#ff8c5a', '#f5d76e', '#9b8cff', '#ff6fa8', '#6fc3ff']

const ListSessionsQuerySchema = z.object({
  playerId: z.string().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
})

const LeaderboardQuerySchema = z.object({
  /** Catalog ActivityKey (e.g. exercise:squat) or legacy kind (squat/targets/dodge/yoga). */
  activity: z.string().min(1).default('squat'),
  pose: z.string().optional(),
  period: z.enum(['week', 'all']).default('week'),
})

/** Resolve legacy kind+pose or a catalog ActivityKey into an Activity for ranking. */
function playFamily(key: string): string {
  if (key.startsWith('game:')) return 'arcade'
  if (key.startsWith('party:')) return 'party'
  if (key.startsWith('workout:')) return 'workout'
  if (key.startsWith('pose:')) return 'pose'
  if (key.startsWith('flow:')) return 'flow'
  return 'exercise'
}

function resolveLeaderboardActivity(q: {
  activity: string
  pose?: string
}): Activity {
  if (isActivityKey(q.activity)) return activityFromKey(q.activity)
  if (q.activity === 'yoga') {
    return parseWith(ActivitySchema, { kind: 'yoga', pose: q.pose })
  }
  return parseWith(ActivitySchema, { kind: q.activity })
}

const handlers: Record<FamilyRouteKey, FamilyHandler> = {
  'GET /players': async ({ familyId }, deps) =>
    json(200, { players: await deps.repo.listPlayers(familyId) }),

  'POST /players': async ({ familyId, body, nowMs }, deps) => {
    const input = parseWith(CreatePlayerBodySchema, body)
    const existing = await deps.repo.listPlayers(familyId)
    const player: Player = {
      id: asPlayerId(ulid(nowMs)),
      name: input.name,
      color: input.color ?? PLAYER_COLORS[existing.length % PLAYER_COLORS.length]!,
      createdAt: new Date(nowMs).toISOString(),
    }
    await deps.repo.savePlayer(familyId, player)
    return json(201, { player })
  },

  'GET /sessions': async ({ familyId, query }, deps) => {
    const { playerId, limit } = parseWith(ListSessionsQuerySchema, query)
    const sessions = await deps.repo.listSessions(familyId, {
      playerId: playerId === undefined ? undefined : asPlayerId(playerId),
      limit,
    })
    return json(200, { sessions })
  },

  'POST /sessions': async ({ familyId, body }, deps) => {
    // recordingKey is server-owned (see recordingKey()), so a client value is dropped.
    const { recordingKey: _clientKey, ...input } = parseWith(CreateSessionBodySchema, body)
    const session: SessionResult = {
      ...input,
      id: asSessionId(input.id),
      playerId: asPlayerId(input.playerId),
      context: input.context
        ? {
            ...input.context,
            matchId:
              input.context.matchId === undefined
                ? undefined
                : asMatchId(input.context.matchId),
          }
        : undefined,
      metrics: input.metrics
        ? {
            ...input.metrics,
            holds: input.metrics.holds?.map((h) => ({
              ...h,
              key: h.key as ActivityKey,
            })),
          }
        : undefined,
    }
    const saved = await deps.repo.saveSession(familyId, session)
    if (saved.created) {
      deps.metrics?.sessionsSaved?.(1)
      deps.metrics?.playMix?.(playFamily(activityKey(session.activity)))
    }
    return json(saved.created ? 201 : 200, { session: saved.session })
  },

  'POST /sessions/{id}/recording-url': async ({ familyId, params }, deps) => {
    const sessionId = asSessionId(params.id ?? '')
    const session = await deps.repo.getSession(familyId, sessionId)
    if (!session) return json(404, { error: 'session_not_found' })
    const key = recordingKey(familyId, sessionId)
    await deps.repo.attachRecordingKey(familyId, sessionId, key)
    return json(200, {
      uploadUrl: await deps.presignRecordingPut(key),
      recordingKey: key,
      uploadHeaders: RECORDING_UPLOAD_HEADERS,
      maxBytes: MAX_RECORDING_BYTES,
      expiresInSeconds: RECORDING_URL_TTL_SECONDS,
    })
  },

  'GET /sessions/{id}/recording-url': async ({ familyId, params }, deps) => {
    const sessionId = asSessionId(params.id ?? '')
    const session = await deps.repo.getSession(familyId, sessionId)
    if (!session) return json(404, { error: 'session_not_found' })
    if (!session.recordingKey) return json(404, { error: 'recording_not_found' })
    const key = recordingKey(familyId, sessionId)
    if (session.recordingKey !== key) return json(404, { error: 'recording_not_found' })
    return json(200, {
      downloadUrl: await deps.presignRecordingGet(key),
      recordingKey: key,
      expiresInSeconds: RECORDING_URL_TTL_SECONDS,
    })
  },

  'GET /leaderboard': async ({ familyId, query, nowMs }, deps) => {
    const q = parseWith(LeaderboardQuerySchema, query)
    const activity = resolveLeaderboardActivity(q)
    const key = activityKey(activity)
    if (q.period === 'all') {
      const [stats, players] = await Promise.all([
        deps.repo.listActivityStats(familyId, key),
        deps.repo.listPlayers(familyId),
      ])
      const byId = new Map(players.map((p) => [p.id, p]))
      const rules = activityRankRules(key)
      const sorted = [...stats].sort((a, b) => {
        const byValue = rules.better === 'lower' ? a.value - b.value : b.value - a.value
        return byValue || a.playerId.localeCompare(b.playerId)
      })
      let lastValue: number | null = null
      let lastRank = 0
      const entries = sorted.map((entry, index) => {
        const rank = lastValue !== null && entry.value === lastValue ? lastRank : index + 1
        lastValue = entry.value
        lastRank = rank
        return {
          rank,
          playerId: entry.playerId,
          value: entry.value,
          sessions: entry.sessions,
          name: byId.get(entry.playerId)?.name ?? 'Player',
          color: byId.get(entry.playerId)?.color ?? PLAYER_COLORS[0],
        }
      })
      return json(200, { activity, activityKey: key, period: q.period, entries })
    }
    const [sessions, players] = await Promise.all([
      deps.repo.listSessions(familyId, {
        sinceMs: q.period === 'week' ? saigonWeekStartMs(nowMs) : undefined,
      }),
      deps.repo.listPlayers(familyId),
    ])
    const byId = new Map(players.map((p) => [p.id, p]))
    const entries = rankPlayers(sessions, key, q.period, nowMs).map((e) => ({
      ...e,
      name: byId.get(e.playerId)?.name ?? 'Player',
      color: byId.get(e.playerId)?.color ?? PLAYER_COLORS[0],
    }))
    return json(200, { activity, activityKey: key, period: q.period, entries })
  },

  'POST /telemetry': async ({ familyId, body }, deps) => {
    const input = parseWith(
      z.object({
        sessionId: z.string().min(1).max(64),
        fps: z.number().positive().max(240),
        tier: z.enum(['gpu', 'cpu']),
      }),
      body,
    )
    const ok = await deps.repo.tryConsumeBeacon(familyId, input.sessionId)
    if (!ok) return json(429, { error: 'beacon_sent' })
    deps.metrics?.clientFps?.(input.tier, input.fps)
    return json(200, { ok: true })
  },

  'POST /matches': async ({ familyId, body }, deps) => {
    const input = parseWith(MatchRecordSchema, body)
    const match: MatchRecord = {
      id: asMatchId(input.id),
      players: input.players.map((id) => asPlayerId(id)),
      rounds: input.rounds.map((round) => ({
        key: round.key as MatchRecord['rounds'][number]['key'],
        winner: round.winner,
        scores: round.scores,
      })),
      winner: input.winner,
      seed: input.seed,
      createdAt: input.createdAt,
    }
    for (const playerId of match.players) {
      if (!(await deps.repo.getPlayer(familyId, playerId))) {
        return json(404, { error: 'player_not_found' })
      }
    }
    const saved = await deps.repo.saveMatch(familyId, match)
    return json(saved.created ? 201 : 200, { match: saved.match })
  },

  'GET /matches': async ({ familyId, query }, deps) => {
    const q = parseWith(
      z.object({
        playerId: z.string().min(1).optional(),
        limit: z.coerce.number().int().min(1).max(50).default(20),
      }),
      query,
    )
    const matches = await deps.repo.listMatches(familyId, {
      playerId: q.playerId === undefined ? undefined : asPlayerId(q.playerId),
      limit: q.limit,
    })
    return json(200, { matches })
  },

  'POST /pair': async ({ familyId, nowMs }, deps) => {
    const created = await deps.repo.createPair(familyId, nowMs)
    deps.metrics?.pairingStarted?.()
    return json(201, created)
  },

  'POST /coach/reports': (req, deps) => startCoachJob('report', req, deps),
  'GET /coach/reports/{jobId}': (req, deps) => readCoachJob('report', req, deps),
  'POST /coach/plan-lab': (req, deps) => startCoachJob('planLab', req, deps),
  'GET /coach/plan-lab/{jobId}': (req, deps) => readCoachJob('planLab', req, deps),
}

const JOB_BODY_SCHEMAS = {
  report: CreateCoachJobBodySchema,
  planLab: CreatePlanLabBodySchema,
} satisfies Record<CoachJobKind, z.ZodType>

async function startCoachJob(
  kind: CoachJobKind,
  { familyId, body, nowMs }: FamilyRequest,
  deps: ApiDeps,
): Promise<ApiResult> {
  const input = parseWith(JOB_BODY_SCHEMAS[kind], body)
  const playerId = asPlayerId(input.playerId)
  if (!(await deps.repo.getPlayer(familyId, playerId))) {
    return json(404, { error: 'player_not_found' })
  }
  if (!(await deps.repo.tryConsumeQuota(familyId, saigonDay(nowMs), deps.dailyCoachQuota))) {
    deps.metrics?.quotaRejected?.()
    return json(429, {
      error: 'quota_exceeded',
      message: `The coach has helped your family ${deps.dailyCoachQuota} times today. Come back tomorrow!`,
    })
  }
  const job: CoachJob = {
    kind,
    input: { playerId, days: input.days },
    status: 'pending',
    jobId: asJobId(ulid(nowMs)),
    createdAt: new Date(nowMs).toISOString(),
  }
  await deps.repo.saveJob(familyId, job)
  await deps.invokeWorker({ familyId, jobId: job.jobId })
  return json(202, { jobId: job.jobId })
}

async function readCoachJob(
  kind: CoachJobKind,
  { familyId, params, nowMs }: FamilyRequest,
  deps: ApiDeps,
): Promise<ApiResult> {
  const job = await deps.repo.getJob(familyId, asJobId(params.jobId ?? ''))
  if (!job || job.kind !== kind) return json(404, { error: 'job_not_found' })
  return json(200, publicJob(job, nowMs))
}

const SdpBodySchema = z.object({ sdp: z.string().min(1).max(20_000) })

function pairResult(reason: 'ok' | PairFailure | { sdp: string | null }): ApiResult {
  if (reason === 'ok') return json(200, { ok: true })
  if (typeof reason === 'object') return json(200, reason)
  if (reason === 'used') return json(409, { error: 'pair_used' })
  if (reason === 'expired') return json(404, { error: 'pair_expired' })
  if (reason === 'no_offer') return json(409, { error: 'offer_missing' })
  return json(404, { error: 'pair_not_found' })
}

const pairRouteHandlers = {
  'POST /pair/{code}/offer': async ({ params, body, nowMs }, deps) => {
    const input = parseWith(SdpBodySchema, body)
    return pairResult(await deps.repo.putPairOffer(params.code ?? '', input.sdp, nowMs))
  },
  'GET /pair/{code}/offer': async ({ params, nowMs }, deps) =>
    pairResult(await deps.repo.getPairOffer(params.code ?? '', nowMs)),
  'POST /pair/{code}/answer': async ({ params, body, nowMs }, deps) => {
    const input = parseWith(SdpBodySchema, body)
    const wrote = await deps.repo.putPairAnswer(params.code ?? '', input.sdp, nowMs)
    if (wrote === 'ok') deps.metrics?.pairingConnected?.()
    return pairResult(wrote)
  },
  'GET /pair/{code}/answer': async ({ params, nowMs }, deps) =>
    pairResult(await deps.repo.getPairAnswer(params.code ?? '', nowMs)),
} satisfies Record<
  string,
  (req: { params: Record<string, string | undefined>; body: unknown; nowMs: number }, deps: ApiDeps) => Promise<ApiResult>
>

export function createApiHandler(deps: ApiDeps) {
  return async (event: APIGatewayProxyEventV2): Promise<ApiResult> => {
    try {
      if (event.routeKey === 'GET /health') return json(200, { ok: true })
      if (isPairRoute(event.routeKey)) {
        return await pairRouteHandlers[event.routeKey](
          {
            body: parseJsonBody(event.body, event.isBase64Encoded),
            params: event.pathParameters ?? {},
            nowMs: deps.now(),
          },
          deps,
        )
      }
      if (!isFamilyRoute(event.routeKey)) return json(404, { error: 'not_found' })
      const familyId = getFamilyId(event)
      if (!familyId) return json(401, { error: 'unauthorized' })
      return await handlers[event.routeKey](
        {
          familyId: asFamilyId(familyId),
          body: parseJsonBody(event.body, event.isBase64Encoded),
          query: event.queryStringParameters ?? {},
          params: event.pathParameters ?? {},
          nowMs: deps.now(),
        },
        deps,
      )
    } catch (err) {
      if (err instanceof HttpError) return json(err.status, err.body)
      console.error(err)
      return json(500, { error: 'internal_error' })
    }
  }
}
