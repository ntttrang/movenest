import { asFamilyId, asJobId, asPlayerId } from '@movenest/shared'
import type { APIGatewayProxyEventV2 } from 'aws-lambda'
import { describe, expect, it } from 'vitest'
import { STALE_PENDING_MS, type CoachWorkerEvent } from '../lib/jobs.js'
import { FamilyRepository, InMemoryDocumentStore } from '../lib/repository.js'
import { session, validReport } from '../testing/fakes.js'
import { createApiHandler } from './router.js'

const NOW = Date.parse('2026-12-07T03:00:00.000Z')

function setup(opts: { quota?: number } = {}) {
  const repo = new FamilyRepository(new InMemoryDocumentStore())
  const invoked: CoachWorkerEvent[] = []
  const presignedPuts: string[] = []
  const presignedGets: string[] = []
  let nowMs = NOW
  const api = createApiHandler({
    repo,
    invokeWorker: async (event) => {
      invoked.push(event)
    },
    presignRecordingPut: async (key) => {
      presignedPuts.push(key)
      return `https://recordings.example/${key}?signed`
    },
    presignRecordingGet: async (key) => {
      presignedGets.push(key)
      return `https://recordings.example/${key}?download`
    },
    dailyCoachQuota: opts.quota ?? 5,
    now: () => nowMs,
  })

  async function call(
    routeKey: string,
    opts: {
      family?: string | null
      body?: unknown
      rawBody?: string
      query?: Record<string, string>
      params?: Record<string, string>
    } = {},
  ) {
    const event = {
      routeKey,
      rawPath: routeKey.split(' ')[1],
      body: opts.rawBody ?? (opts.body === undefined ? undefined : JSON.stringify(opts.body)),
      isBase64Encoded: false,
      queryStringParameters: opts.query,
      pathParameters: opts.params,
      requestContext:
        opts.family === null
          ? {}
          : { authorizer: { jwt: { claims: { sub: opts.family ?? 'family-a' } } } },
    } as unknown as APIGatewayProxyEventV2
    const res = await api(event)
    return { status: res.statusCode, body: JSON.parse(res.body ?? 'null') }
  }

  async function addPlayer(name: string, family = 'family-a') {
    const res = await call('POST /players', { family, body: { name } })
    return res.body.player.id as string
  }

  return {
    repo,
    invoked,
    presigned: presignedPuts,
    presignedGets,
    call,
    addPlayer,
    advance: (ms: number) => {
      nowMs += ms
    },
  }
}

describe('auth', () => {
  it('rejects family routes without JWT claims', async () => {
    const { call } = setup()
    expect((await call('GET /sessions', { family: null })).status).toBe(401)
  })

  it('serves /health without a token', async () => {
    const { call } = setup()
    expect(await call('GET /health', { family: null })).toEqual({ status: 200, body: { ok: true } })
  })
})

describe('family isolation', () => {
  it('scopes every read to the JWT family, never the body', async () => {
    const { call, addPlayer } = setup()
    const mom = await addPlayer('Mom')
    const s = session(mom, NOW - 60_000)
    await call('POST /sessions', { body: { ...s, familyId: 'family-b' } })
    const report = await call('POST /coach/reports', { body: { playerId: mom } })

    const asB = { family: 'family-b' }
    expect((await call('GET /sessions', asB)).body).toEqual({ sessions: [] })
    expect((await call('GET /players', asB)).body).toEqual({ players: [] })
    expect((await call('POST /sessions/{id}/recording-url', { ...asB, params: { id: s.id } })).status).toBe(404)
    expect((await call('GET /coach/reports/{jobId}', { ...asB, params: { jobId: report.body.jobId } })).status).toBe(404)
    expect((await call('POST /coach/reports', { ...asB, body: { playerId: mom } })).status).toBe(404)

    expect((await call('GET /sessions')).body.sessions).toHaveLength(1)
  })
})

describe('POST /sessions', () => {
  it('returns 201, then 200 with the stored session when the id repeats', async () => {
    const { call } = setup()
    const s = session('p1', NOW, { kind: 'reps', reps: 3 })

    const first = await call('POST /sessions', { body: s })
    const retry = await call('POST /sessions', { body: { ...s, score: { kind: 'reps', reps: 9 } } })

    expect(first).toEqual({ status: 201, body: { session: s } })
    expect(retry).toEqual({ status: 200, body: { session: s } })
    expect((await call('GET /sessions')).body.sessions).toEqual([s])
  })

  it('rejects an invalid body with zod issues and bad JSON with 400', async () => {
    const { call } = setup()
    const invalid = await call('POST /sessions', { body: { id: 'x', score: { kind: 'reps', reps: -1 } } })
    expect(invalid.status).toBe(400)
    expect(invalid.body.error).toBe('invalid_request')
    expect(invalid.body.issues.length).toBeGreaterThan(0)

    expect((await call('POST /sessions', { rawBody: '{not json' })).status).toBe(400)
  })

  it('ignores a client-supplied recordingKey', async () => {
    const { call } = setup()
    const s = session('p1', NOW)
    await call('POST /sessions', { body: { ...s, recordingKey: 'families/family-b/sessions/x.json.gz' } })
    expect((await call('GET /sessions')).body.sessions[0].recordingKey).toBeUndefined()
  })
})

describe('recording upload URL', () => {
  it('presigns only a key under the caller family prefix and attaches it to the session', async () => {
    const { call, presigned } = setup()
    const s = session('p1', NOW)
    await call('POST /sessions', { body: s })

    const res = await call('POST /sessions/{id}/recording-url', { params: { id: s.id } })

    expect(res.status).toBe(200)
    expect(presigned).toEqual([`families/family-a/sessions/${s.id}.json.gz`])
    expect(res.body).toMatchObject({
      recordingKey: `families/family-a/sessions/${s.id}.json.gz`,
      uploadHeaders: { 'content-encoding': 'gzip', 'content-type': 'application/json' },
      maxBytes: expect.any(Number),
    })
    expect((await call('GET /sessions')).body.sessions[0].recordingKey).toBe(
      `families/family-a/sessions/${s.id}.json.gz`,
    )
  })

  it('issues a download URL only for sessions that already have a recording key', async () => {
    const { call, presignedGets } = setup()
    const s = session('p1', NOW)
    await call('POST /sessions', { body: s })

    expect((await call('GET /sessions/{id}/recording-url', { params: { id: s.id } })).status).toBe(404)

    await call('POST /sessions/{id}/recording-url', { params: { id: s.id } })
    const res = await call('GET /sessions/{id}/recording-url', { params: { id: s.id } })
    expect(res.status).toBe(200)
    expect(presignedGets).toEqual([`families/family-a/sessions/${s.id}.json.gz`])
    expect(res.body.downloadUrl).toContain('download')
  })
})

describe('coach jobs', () => {
  it('creates a pending job, starts the worker and returns 202', async () => {
    const { call, addPlayer, invoked } = setup()
    const mom = await addPlayer('Mom')

    const res = await call('POST /coach/reports', { body: { playerId: mom } })

    expect(res.status).toBe(202)
    expect(invoked).toEqual([{ familyId: 'family-a', jobId: res.body.jobId }])
    const job = await call('GET /coach/reports/{jobId}', { params: { jobId: res.body.jobId } })
    expect(job).toEqual({
      status: 200,
      body: { status: 'pending', jobId: res.body.jobId, createdAt: new Date(NOW).toISOString() },
    })
    expect((await call('GET /coach/plan-lab/{jobId}', { params: { jobId: res.body.jobId } })).status).toBe(404)
  })

  it('returns 404 for an unknown player without spending quota or invoking', async () => {
    const { call, invoked } = setup({ quota: 1 })
    expect((await call('POST /coach/plan-lab', { body: { playerId: 'nobody' } })).status).toBe(404)
    expect(invoked).toEqual([])
  })

  it('blocks the 6th coach request of the day with 429', async () => {
    const { call, addPlayer, invoked, advance } = setup()
    const mom = await addPlayer('Mom')
    const statuses = []
    for (let i = 0; i < 6; i++) {
      statuses.push((await call('POST /coach/reports', { body: { playerId: mom } })).status)
    }
    expect(statuses).toEqual([202, 202, 202, 202, 202, 429])
    expect(invoked).toHaveLength(5)

    advance(24 * 60 * 60 * 1000)
    expect((await call('POST /coach/plan-lab', { body: { playerId: mom } })).status).toBe(202)
  })

  it('reports a job lost by the worker as failed once it is stale', async () => {
    const { call, addPlayer, advance } = setup()
    const mom = await addPlayer('Mom')
    const { jobId } = (await call('POST /coach/reports', { body: { playerId: mom } })).body

    advance(STALE_PENDING_MS + 1)
    const res = await call('GET /coach/reports/{jobId}', { params: { jobId } })

    expect(res.body.status).toBe('failed')
  })

  it('returns a finished job with its result and usage', async () => {
    const { call, addPlayer, repo } = setup()
    const mom = await addPlayer('Mom')
    const { jobId } = (await call('POST /coach/reports', { body: { playerId: mom } })).body
    const pending = (await repo.getJob(asFamilyId('family-a'), asJobId(jobId)))!
    const result = validReport([])
    const usage = { inputTokens: 1, outputTokens: 2, toolCalls: 3 }
    await repo.updateJob(asFamilyId('family-a'), {
      kind: 'report',
      input: { playerId: asPlayerId(mom), days: 14 },
      jobId: pending.jobId,
      createdAt: pending.createdAt,
      status: 'done',
      result: { ...result, evidence: [] },
      usage,
    })

    const res = await call('GET /coach/reports/{jobId}', { params: { jobId } })

    expect(res.body).toEqual({ status: 'done', jobId, createdAt: pending.createdAt, result, usage })
  })
})

describe('GET /leaderboard', () => {
  it('ranks this week\u2019s squat totals with player names', async () => {
    const { call, addPlayer } = setup()
    const mom = await addPlayer('Mom')
    const bin = await addPlayer('Bin')
    for (const s of [
      session(mom, NOW - 60_000, { kind: 'reps', reps: 8 }),
      session(bin, NOW - 120_000, { kind: 'reps', reps: 5 }),
      session(bin, NOW - 180_000, { kind: 'reps', reps: 6 }),
    ]) {
      await call('POST /sessions', { body: s })
    }

    const res = await call('GET /leaderboard', { query: { activity: 'squat', period: 'week' } })

    expect(res.status).toBe(200)
    expect(res.body.entries.map((e: { name: string; rank: number; value: number }) => [e.name, e.rank, e.value])).toEqual([
      ['Bin', 1, 11],
      ['Mom', 2, 8],
    ])
  })

  it('requires a pose for yoga', async () => {
    const { call } = setup()
    expect((await call('GET /leaderboard', { query: { activity: 'yoga' } })).status).toBe(400)
  })

  it('accepts a catalog activity key', async () => {
    const { call, addPlayer } = setup()
    const mom = await addPlayer('Mom')
    await call('POST /sessions', {
      body: session(mom, NOW - 60_000, { kind: 'reps', reps: 4 }),
    })
    const res = await call('GET /leaderboard', {
      query: { activity: 'exercise:squat', period: 'week' },
    })
    expect(res.status).toBe(200)
    expect(res.body.activityKey).toBe('exercise:squat')
    expect(res.body.entries[0]).toMatchObject({ name: 'Mom', value: 4 })
  })
})

describe('matches', () => {
  const matchBody = (players: string[]) => ({
    id: '01JMATCHPARTY00000000000001',
    players,
    rounds: [
      { key: 'game:dumpling-catch', winner: 'tie', scores: [10, 10] },
      { key: 'game:jelly-bonk', winner: '0', scores: [6, 2] },
      { key: 'game:statue-stop', winner: '1', scores: [1, 4] },
    ],
    winner: 'tie',
    seed: 42,
    createdAt: '2026-12-07T03:00:00.000Z',
  })

  it('stores a match for the signed-in family and reads it back', async () => {
    const { call, addPlayer } = setup()
    const kip = await addPlayer('Kip')
    const pia = await addPlayer('Pia')
    const created = await call('POST /matches', { body: matchBody([kip, pia]) })
    expect(created.status).toBe(201)
    const again = await call('POST /matches', { body: matchBody([kip, pia]) })
    expect(again.status).toBe(200)
    const listed = await call('GET /matches', { query: { playerId: pia } })
    expect(listed.status).toBe(200)
    expect(listed.body.matches).toHaveLength(1)
    expect(listed.body.matches[0].seed).toBe(42)
  })

  it('does not leak matches across families', async () => {
    const { call, addPlayer } = setup()
    const kip = await addPlayer('Kip')
    await call('POST /matches', { body: matchBody([kip]) })
    const other = await call('GET /matches', { family: 'family-b' })
    expect(other.status).toBe(200)
    expect(other.body.matches).toEqual([])
  })

  it('rejects a match that names a player from outside the family', async () => {
    const { call } = setup()
    const res = await call('POST /matches', { body: matchBody(['missing-player']) })
    expect(res.status).toBe(404)
  })

  it('requires a JWT', async () => {
    const { call } = setup()
    expect((await call('GET /matches', { family: null })).status).toBe(401)
  })
})

describe('phone cam pairing', () => {
  it('exchanges one offer and one answer without a JWT on the phone routes', async () => {
    const { call } = setup()
    const created = await call('POST /pair')
    expect(created.status).toBe(201)
    const params = { code: created.body.code as string }
    expect(
      (await call('POST /pair/{code}/offer', { family: null, params, body: { sdp: 'offer' } })).status,
    ).toBe(200)
    expect((await call('GET /pair/{code}/offer', { family: null, params })).body.sdp).toBe('offer')
    expect(
      (await call('POST /pair/{code}/answer', { family: null, params, body: { sdp: 'answer' } })).status,
    ).toBe(200)
    expect((await call('GET /pair/{code}/answer', { family: null, params })).body.sdp).toBe('answer')
    expect(
      (await call('POST /pair/{code}/offer', { family: null, params, body: { sdp: 'again' } })).status,
    ).toBe(409)
  })

  it('stops serving the code 10 minutes after it was created', async () => {
    const { call, advance } = setup()
    const created = await call('POST /pair')
    const params = { code: created.body.code as string }
    await call('POST /pair/{code}/offer', { family: null, params, body: { sdp: 'offer' } })
    advance(10 * 60 * 1000)
    expect((await call('GET /pair/{code}/offer', { family: null, params })).body.error).toBe('pair_expired')
  })

  it('requires a JWT to mint a code and does not list the pair as a family session', async () => {
    const { call, repo } = setup()
    expect((await call('POST /pair', { family: null })).status).toBe(401)
    await call('POST /pair')
    expect(await repo.listSessions(asFamilyId('family-a'))).toEqual([])
  })
})

describe('telemetry beacon', () => {
  it('accepts one beacon per session and refuses the second', async () => {
    const { call } = setup()
    const body = { sessionId: 'sess-1', fps: 30, tier: 'gpu' }
    expect((await call('POST /telemetry', { body })).status).toBe(200)
    expect((await call('POST /telemetry', { body })).status).toBe(429)
  })
})
