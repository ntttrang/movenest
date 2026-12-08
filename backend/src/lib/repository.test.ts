import { asFamilyId, asJobId, asPlayerId, familyPk, ulid } from '@movenest/shared'
import { describe, expect, it } from 'vitest'
import { session } from '../testing/fakes.js'
import { createDynamoDocumentStore } from './dynamoStore.js'
import type { CoachJob } from './jobs.js'
import { FamilyRepository, InMemoryDocumentStore } from './repository.js'

const A = asFamilyId('family-a')
const B = asFamilyId('family-b')
const DAY = 24 * 60 * 60 * 1000
const T0 = Date.parse('2026-12-01T03:00:00.000Z')

function repo() {
  return new FamilyRepository(new InMemoryDocumentStore())
}

describe('phone cam pairing', () => {
  it('writes PAIR# and leaves the family partition empty', async () => {
    const store = new InMemoryDocumentStore()
    const r = new FamilyRepository(store)
    const pair = await r.createPair(A, T0)
    expect(pair.code).toMatch(/^\d{6}$/)
    expect(await store.query(familyPk(A), { prefix: '' })).toEqual([])
    expect(await store.query(familyPk(B), { prefix: '' })).toEqual([])
    const item = await store.get(`PAIR#${pair.code}`, 'META')
    expect(item?.PK).toBe(`PAIR#${pair.code}`)
    expect(item?.familyId).toBe(A)
  })

  it('accepts one offer and one answer, then refuses reuse, and hides the code after 10 minutes', async () => {
    const r = repo()
    const pair = await r.createPair(A, T0)
    expect(await r.putPairAnswer(pair.code, 'answer', T0)).toBe('no_offer')
    expect(await r.putPairOffer(pair.code, 'offer', T0)).toBe('ok')
    expect(await r.putPairOffer(pair.code, 'again', T0)).toBe('used')
    expect(await r.getPairOffer(pair.code, T0)).toEqual({ sdp: 'offer' })
    expect(await r.putPairAnswer(pair.code, 'answer', T0)).toBe('ok')
    expect(await r.putPairAnswer(pair.code, 'again', T0)).toBe('used')
    expect(await r.getPairAnswer(pair.code, T0 + 10 * 60 * 1000 - 1)).toEqual({ sdp: 'answer' })
    expect(await r.getPairOffer(pair.code, T0 + 10 * 60 * 1000)).toBe('expired')
    expect(await r.getPairAnswer(pair.code, T0 + 10 * 60 * 1000)).toBe('expired')
  })
})

describe('activity stats', () => {
  it('keeps an all-time total past the 1000-session scan cap', async () => {
    const r = repo()
    for (let i = 0; i < 1001; i++) {
      await r.saveSession(A, session('p1', T0 + i, { kind: 'reps', reps: 1 }))
    }
    await r.saveSession(A, session('p2', T0 + 2000, { kind: 'reps', reps: 5 }))
    const stats = await r.listActivityStats(A, 'exercise:squat')
    const p1 = stats.find((row) => row.playerId === asPlayerId('p1'))
    expect(p1?.sessions).toBe(1001)
    expect(p1?.value).toBe(1001)
    expect(stats.find((row) => row.playerId === asPlayerId('p2'))?.value).toBe(5)
  })

  it('allows one beacon per session', async () => {
    const r = repo()
    expect(await r.tryConsumeBeacon(A, 'sess-1')).toBe(true)
    expect(await r.tryConsumeBeacon(A, 'sess-1')).toBe(false)
    expect(await r.tryConsumeBeacon(A, 'sess-2')).toBe(true)
  })
})

describe('FamilyRepository sessions', () => {
  it('keeps the first write when a session id is saved twice', async () => {
    const r = repo()
    const first = session('p1', T0, { kind: 'reps', reps: 3 })
    expect(await r.saveSession(A, first)).toEqual({ created: true, session: first })

    const retry = await r.saveSession(A, { ...first, score: { kind: 'reps', reps: 99 } })

    expect(retry).toEqual({ created: false, session: first })
    expect(await r.listSessions(A)).toEqual([first])
  })

  it('lists newest first, filtered by player, window and limit', async () => {
    const r = repo()
    const old = session('p1', T0)
    const mid = session('p2', T0 + DAY)
    const recent = session('p1', T0 + 2 * DAY)
    for (const s of [old, recent, mid]) await r.saveSession(A, s)

    expect(await r.listSessions(A)).toEqual([recent, mid, old])
    expect(await r.listSessions(A, { playerId: asPlayerId('p1') })).toEqual([recent, old])
    expect(await r.listSessions(A, { sinceMs: T0 + DAY })).toEqual([recent, mid])
    expect(await r.listSessions(A, { limit: 1 })).toEqual([recent])
  })

  it('never returns another family\u2019s data', async () => {
    const r = repo()
    const s = session('p1', T0)
    await r.saveSession(A, s)
    await r.savePlayer(A, { id: asPlayerId('p1'), name: 'Mom', color: '#fff', createdAt: s.startedAt })

    expect(await r.listSessions(B)).toEqual([])
    expect(await r.getSession(B, s.id)).toBeNull()
    expect(await r.listPlayers(B)).toEqual([])
    expect(await r.getPlayer(B, asPlayerId('p1'))).toBeNull()
  })
})

describe('FamilyRepository jobs and quota', () => {
  it('round-trips a job through pending and done', async () => {
    const r = repo()
    const pending: CoachJob = {
      kind: 'report',
      input: { playerId: asPlayerId('p1'), days: 14 },
      status: 'pending',
      jobId: asJobId(ulid(T0)),
      createdAt: new Date(T0).toISOString(),
    }
    await r.saveJob(A, pending)
    expect(await r.getJob(A, pending.jobId)).toEqual(pending)
    expect(await r.getJob(B, pending.jobId)).toBeNull()

    const failed: CoachJob = { ...pending, status: 'failed', error: 'boom' }
    await r.updateJob(A, failed)
    expect(await r.getJob(A, pending.jobId)).toEqual(failed)
  })

  it('allows max requests per family per day, then refuses', async () => {
    const r = repo()
    const results = []
    for (let i = 0; i < 6; i++) results.push(await r.tryConsumeQuota(A, '2026-12-07', 5))
    expect(results).toEqual([true, true, true, true, true, false])
    expect(await r.tryConsumeQuota(A, '2026-12-08', 5)).toBe(true)
    expect(await r.tryConsumeQuota(B, '2026-12-07', 5)).toBe(true)
  })
})

describe('createDynamoDocumentStore', () => {
  function fakeClient(respond: (input: Record<string, unknown>, call: number) => unknown) {
    const inputs: Array<Record<string, unknown>> = []
    return {
      inputs,
      send: async (command: { input: Record<string, unknown> }) => {
        inputs.push(command.input)
        return respond(command.input, inputs.length)
      },
    }
  }

  it('maps a failed put-if-absent to "exists"', async () => {
    const client = fakeClient(() => {
      throw Object.assign(new Error('conditional'), { name: 'ConditionalCheckFailedException' })
    })
    const store = createDynamoDocumentStore('T', client as never)

    const result = await store.put({ PK: 'FAMILY#a', SK: 'SESSION#1', entity: 'session' }, 'absent')

    expect(result).toBe('exists')
    expect(client.inputs[0]).toMatchObject({ ConditionExpression: 'attribute_not_exists(SK)' })
  })

  it('follows query pages until the limit is reached', async () => {
    const item = (n: number) => ({ PK: 'FAMILY#a', SK: `SESSION#${n}`, entity: 'session' })
    const client = fakeClient((_input, call) =>
      call === 1
        ? { Items: [item(3), item(2)], LastEvaluatedKey: { PK: 'FAMILY#a', SK: 'SESSION#2' } }
        : { Items: [item(1)] },
    )
    const store = createDynamoDocumentStore('T', client as never)

    const items = await store.query('FAMILY#a', { prefix: 'SESSION#' }, 3)

    expect(items.map((i) => i.SK)).toEqual(['SESSION#3', 'SESSION#2', 'SESSION#1'])
    expect(client.inputs[1]).toMatchObject({
      ExclusiveStartKey: { PK: 'FAMILY#a', SK: 'SESSION#2' },
      Limit: 1,
    })
  })
})
