import { describe, expect, it } from 'vitest'
import {
  asPlayerId,
  asSessionId,
  type SessionResult,
} from '@movenest/shared'
import { MemorySessionStore } from '../LocalSessionStore'

function session(id: string, startedAt: string, reps: number): SessionResult {
  return {
    id: asSessionId(id),
    playerId: asPlayerId('player-1'),
    activity: { kind: 'squat' },
    score: { kind: 'reps', reps },
    startedAt,
    endedAt: startedAt,
  }
}

describe('MemorySessionStore', () => {
  it('saves, lists newest first, gets by id, and clears', async () => {
    const store = new MemorySessionStore()
    await store.save(session('a', '2026-12-07T10:00:00.000Z', 3))
    await store.save(session('b', '2026-12-07T11:00:00.000Z', 5))

    expect((await store.list()).map((s) => s.id)).toEqual(['b', 'a'])
    expect((await store.get('a'))?.score).toEqual({ kind: 'reps', reps: 3 })

    await store.clear()
    expect(await store.list()).toEqual([])
  })

  it('overwrites a session saved twice with the same id', async () => {
    const store = new MemorySessionStore()
    await store.save(session('a', '2026-12-07T10:00:00.000Z', 3))
    await store.save(session('a', '2026-12-07T10:00:00.000Z', 7))
    expect(await store.list()).toHaveLength(1)
    expect((await store.get('a'))?.score).toEqual({ kind: 'reps', reps: 7 })
  })

  it('filters by playerId', async () => {
    const store = new MemorySessionStore()
    await store.save(session('a', '2026-12-07T10:00:00.000Z', 3))
    const other: SessionResult = {
      ...session('c', '2026-12-07T12:00:00.000Z', 1),
      playerId: asPlayerId('player-2'),
    }
    await store.save(other)
    expect(await store.list({ playerId: 'player-2' })).toHaveLength(1)
  })
})
