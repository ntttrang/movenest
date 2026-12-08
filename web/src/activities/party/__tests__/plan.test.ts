import { describe, expect, it } from 'vitest'
import { advanceSequence, partySequence, type SequenceCursor } from '../../../engine/sequencer'
import {
  PARTY_MARATHON,
  PARTY_POOL_CORE,
  marathonAvailable,
  planPartyRounds,
  sameMechanicAdjacent,
} from '../plan'
import { listLocalMatches, saveLocalMatch } from '../localMatches'
import type { MatchRecord } from '@movenest/shared'

describe('party planner', () => {
  it('plays every marathon game once and still refuses a short pool', () => {
    expect(marathonAvailable(PARTY_MARATHON.length)).toBe(true)
    expect(PARTY_MARATHON).toHaveLength(9)
    const keys = planPartyRounds(4, 9)
    expect(new Set(keys)).toEqual(new Set(PARTY_MARATHON.map((entry) => entry.key)))
    expect(sameMechanicAdjacent(keys, PARTY_MARATHON)).toBe(false)
    expect(() => planPartyRounds(1, 9, PARTY_POOL_CORE.slice(0, 5))).toThrow(/Marathon/)
  })

  it('5-round samples include the new games', () => {
    const seen = new Set<string>()
    for (let seed = 1; seed <= 40; seed++) {
      for (const key of planPartyRounds(seed, 5)) seen.add(key)
    }
    expect(seen.has('game:rain-maker')).toBe(true)
    expect(seen.has('game:pancake-stack')).toBe(true)
    expect(seen.has('game:dragon-paddle')).toBe(true)
    expect(seen.has('game:lantern-keeper')).toBe(true)
    expect(seen.has('game:chefs-order')).toBe(true)
    expect(seen.has('game:ufo-weave')).toBe(true)
  })

  it.each([1, 2, 7, 19, 100, 256])('seed %s plans 3 and 5 rounds without repeated mechanics', (seed) => {
    for (const rounds of [3, 5]) {
      const keys = planPartyRounds(seed, rounds)
      expect(keys).toHaveLength(rounds)
      expect(new Set(keys).size).toBe(rounds)
      expect(sameMechanicAdjacent(keys, PARTY_POOL_CORE)).toBe(false)
      expect(planPartyRounds(seed, rounds)).toEqual(keys)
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
