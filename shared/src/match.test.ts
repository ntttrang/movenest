import { describe, expect, it } from 'vitest'
import { MatchRecordSchema } from './match.js'

describe('MatchRecord schema', () => {
  it('accepts a two-player Nest Party result', () => {
    const parsed = MatchRecordSchema.parse({
      id: '01JMATCH',
      players: ['p1', 'p2'],
      rounds: [
        { key: 'game:dumpling-catch', winner: 'tie', scores: [10, 10] },
        { key: 'game:statue-stop', winner: '0', scores: [4, 1] },
      ],
      winner: '0',
      seed: 7,
      createdAt: '2026-12-07T03:00:00.000Z',
    })
    expect(parsed.rounds).toHaveLength(2)
  })

  it('rejects an unknown activity key', () => {
    const result = MatchRecordSchema.safeParse({
      id: '01JMATCH',
      players: ['p1'],
      rounds: [{ key: 'game:not-a-game', winner: '0', scores: [1] }],
      winner: '0',
      seed: 1,
      createdAt: '2026-12-07T03:00:00.000Z',
    })
    expect(result.success).toBe(false)
  })
})
