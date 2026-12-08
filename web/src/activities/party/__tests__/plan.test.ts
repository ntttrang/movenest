import { describe, expect, it } from 'vitest'
import { advanceSequence, partySequence, type SequenceCursor } from '../../../engine/sequencer'
import {
  PARTY_MARATHON,
  PARTY_POOL_CORE,
  clampPartyRounds,
  marathonAvailable,
  partyMarathon,
  partyPool,
  planPartyRounds,
  sameMechanicAdjacent,
} from '../plan'
import { listLocalMatches, saveLocalMatch } from '../localMatches'
import type { MatchRecord } from '@movenest/shared'

describe('party planner', () => {
  it('draws only from the five focused games and keeps marathon gated', () => {
    expect(partyPool(false)).toHaveLength(5)
    expect(PARTY_POOL_CORE).toHaveLength(5)
    expect(partyPool(false).map((e) => e.key).sort()).toEqual(
      [
        'game:dragon-paddle',
        'game:dumpling-catch',
        'game:jelly-bonk',
        'game:rooftop-rush',
        'game:statue-stop',
      ].sort(),
    )
    expect(marathonAvailable(partyMarathon(false).length)).toBe(false)
    expect(marathonAvailable(PARTY_MARATHON.length)).toBe(false)
    expect(clampPartyRounds(9, 5)).toBe(5)
    // Query/UI nine-round requests clamp instead of throwing when the pool is short.
    expect(planPartyRounds(1, 9)).toEqual(planPartyRounds(1, 5))
  })

  it('includes restored games when showHidden is on', () => {
    const open = partyPool(true)
    expect(open.length).toBeGreaterThan(5)
    expect(open.some((e) => e.key === 'game:rain-maker')).toBe(true)
    expect(partyMarathon(true)).toHaveLength(9)
    expect(marathonAvailable(partyMarathon(true).length)).toBe(true)
  })

  it('5-round plans use every focused game once', () => {
    const pool = partyPool(false)
    const keys = planPartyRounds(4, 5, pool)
    expect(new Set(keys)).toEqual(new Set(pool.map((entry) => entry.key)))
    expect(sameMechanicAdjacent(keys, pool)).toBe(false)
  })

  it.each([1, 2, 7, 19, 100, 256])('seed %s plans 3 and 5 rounds without repeated mechanics', (seed) => {
    const pool = partyPool(false)
    for (const rounds of [3, 5]) {
      const keys = planPartyRounds(seed, rounds, pool)
      expect(keys).toHaveLength(rounds)
      expect(new Set(keys).size).toBe(rounds)
      expect(sameMechanicAdjacent(keys, pool)).toBe(false)
      expect(planPartyRounds(seed, rounds, pool)).toEqual(keys)
      for (const key of keys) {
        expect(pool.some((entry) => entry.key === key)).toBe(true)
      }
    }
  })

  it('separates duplicate mechanics', () => {
    const pool = [
      { key: 'game:dumpling-catch' as const, mechanic: 'catch' },
      { key: 'game:lantern-keeper' as const, mechanic: 'catch' },
      { key: 'game:jelly-bonk' as const, mechanic: 'bonk' },
    ]
    const keys = planPartyRounds(3, 3, pool)
    expect(sameMechanicAdjacent(keys, pool)).toBe(false)
  })
})

describe('sequence cursor', () => {
  it('rests between party steps and then finishes', () => {
    const sequence = partySequence(['game:dumpling-catch', 'game:jelly-bonk'], 30_000)
    let cursor: SequenceCursor = { index: 0, mode: 'play' }
    cursor = advanceSequence(cursor, sequence)
    expect(cursor).toEqual({ index: 0, mode: 'rest' })
    cursor = advanceSequence(cursor, sequence)
    expect(cursor).toEqual({ index: 1, mode: 'play' })
    cursor = advanceSequence(cursor, sequence)
    cursor = advanceSequence(cursor, sequence)
    expect(cursor.mode).toBe('done')
  })
})

describe('guest matches', () => {
  it('keeps a match locally without an account', () => {
    const match: MatchRecord = {
      id: 'm1' as MatchRecord['id'],
      players: ['p1' as MatchRecord['players'][number]],
      rounds: [{ key: 'game:dumpling-catch', winner: '0', scores: [10] }],
      winner: '0',
      seed: 1,
      createdAt: '2026-12-07T03:00:00.000Z',
    }
    saveLocalMatch(match)
    expect(listLocalMatches()[0]?.id).toBe('m1')
  })
})
