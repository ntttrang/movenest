import { describe, expect, it } from 'vitest'
import {
  asFamilyId,
  asPlayerId,
  asSessionId,
  ulid,
} from '@movenest/shared'
import { createHandler, createTestDeps } from './handler.js'
import type { APIGatewayProxyEventV2 } from 'aws-lambda'

function event(partial: {
  method: string
  path: string
  body?: unknown
  sub?: string | null
  query?: Record<string, string>
}): APIGatewayProxyEventV2 {
  return {
    version: '2.0',
    routeKey: `${partial.method} ${partial.path}`,
    rawPath: partial.path,
    rawQueryString: '',
    headers: {},
    queryStringParameters: partial.query,
    requestContext: {
      accountId: '123',
      apiId: 'api',
      domainName: 'example.com',
      domainPrefix: 'example',
      http: {
        method: partial.method,
        path: partial.path,
        protocol: 'HTTP/1.1',
        sourceIp: '127.0.0.1',
        userAgent: 'vitest',
      },
      requestId: 'req',
      routeKey: `${partial.method} ${partial.path}`,
      stage: '$default',
      time: '',
      timeEpoch: Date.now(),
      authorizer:
        partial.sub === null
          ? undefined
          : {
              jwt: {
                claims: { sub: partial.sub ?? 'family-a' },
              },
            },
    },
    isBase64Encoded: false,
    body: partial.body ? JSON.stringify(partial.body) : undefined,
  } as APIGatewayProxyEventV2
}

describe('api handler', () => {
  it('rejects missing auth', async () => {
    const deps = createTestDeps()
    const handler = createHandler(deps)
    const res = await handler(event({ method: 'GET', path: '/players', sub: null }), {} as never, () => {})
    expect(res).toMatchObject({ statusCode: 401 })
  })

  it('isolates families', async () => {
    const deps = createTestDeps()
    const handler = createHandler(deps)
    await handler(
      event({
        method: 'POST',
        path: '/players',
        sub: 'family-a',
        body: { name: 'Mom' },
      }),
      {} as never,
      () => {},
    )
    const b = await handler(
      event({ method: 'GET', path: '/players', sub: 'family-b' }),
      {} as never,
      () => {},
    )
    const payload = JSON.parse((b as { body: string }).body)
    expect(payload.players).toEqual([])
  })

  it('idempotent session PUT by id', async () => {
    const deps = createTestDeps()
    const handler = createHandler(deps)
    const id = ulid()
    const body = {
      id,
      playerId: 'player-1',
      activity: { kind: 'squat' },
      score: { kind: 'reps', reps: 3 },
      startedAt: '2026-12-07T10:00:00.000Z',
      endedAt: '2026-12-07T10:05:00.000Z',
    }
    const first = await handler(
      event({ method: 'POST', path: '/sessions', body }),
      {} as never,
      () => {},
    )
    const second = await handler(
      event({ method: 'POST', path: '/sessions', body: { ...body, score: { kind: 'reps', reps: 9 } } }),
      {} as never,
      () => {},
    )
    expect(first).toMatchObject({ statusCode: 201 })
    expect(second).toMatchObject({ statusCode: 200 })
    const listed = await deps.repo.listSessions(asFamilyId('family-a'))
    expect(listed).toHaveLength(1)
    expect(listed[0]?.score).toEqual({ kind: 'reps', reps: 3 })
    expect(listed[0]?.id).toBe(asSessionId(id))
  })

  it('enforces coach quota', async () => {
    const deps = createTestDeps()
    deps.dailyCoachQuota = 1
    const handler = createHandler(deps)
    const body = { playerId: 'player-1', days: 7 }
    const a = await handler(
      event({ method: 'POST', path: '/coach/reports', body }),
      {} as never,
      () => {},
    )
    const b = await handler(
      event({ method: 'POST', path: '/coach/reports', body }),
      {} as never,
      () => {},
    )
    expect(a).toMatchObject({ statusCode: 202 })
    expect(b).toMatchObject({ statusCode: 429 })
  })
})

describe('leaderboard helper import', () => {
  it('ranks by points', async () => {
    const { rankPlayers } = await import('../lib/leaderboard.js')
    const rows = rankPlayers(
      [
        {
          id: asSessionId('1'),
          playerId: asPlayerId('p2'),
          activity: { kind: 'squat' },
          score: { kind: 'reps', reps: 5 },
          startedAt: '2026-12-01T00:00:00.000Z',
          endedAt: '2026-12-01T00:00:00.000Z',
        },
        {
          id: asSessionId('2'),
          playerId: asPlayerId('p1'),
          activity: { kind: 'squat' },
          score: { kind: 'reps', reps: 8 },
          startedAt: '2026-12-02T00:00:00.000Z',
          endedAt: '2026-12-02T00:00:00.000Z',
        },
      ],
      { kind: 'squat' },
    )
    expect(rows.map((r) => r.playerId)).toEqual(['p1', 'p2'])
  })
})
