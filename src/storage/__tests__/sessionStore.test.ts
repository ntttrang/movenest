import { describe, expect, it } from 'vitest'
import { MemorySessionStore } from '../LocalStorageSessionStore'
import type { SessionRecord } from '../types'

function session(id: string, startedAt: string, reps: number): SessionRecord {
  return {
    id,
    player: 'player-1',
    exercise: 'squat',
    reps,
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
    expect((await store.get('a'))?.reps).toBe(3)

    await store.clear()
    expect(await store.list()).toEqual([])
  })

  it('overwrites a session saved twice with the same id', async () => {
    const store = new MemorySessionStore()
    await store.save(session('a', '2026-12-07T10:00:00.000Z', 3))
    await store.save(session('a', '2026-12-07T10:00:00.000Z', 7))
    expect(await store.list()).toHaveLength(1)
    expect((await store.get('a'))?.reps).toBe(7)
  })
})
