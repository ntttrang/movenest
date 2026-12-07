import { describe, expect, it } from 'vitest'
import { asPlayerId, asSessionId, type SessionResult } from './index.js'
import { rankPlayers } from './leaderboard.js'

const NOW = Date.parse('2026-12-07T03:00:00.000Z') // Mon 10:00 Saigon

function session(
  player: string,
  at: number,
  score: SessionResult['score'],
  activity: SessionResult['activity'] = { kind: 'squat' },
): SessionResult {
  return {
    id: asSessionId(`${player}-${at}`),
    playerId: asPlayerId(player),
    activity,
    score,
    startedAt: new Date(at).toISOString(),
    endedAt: new Date(at + 60_000).toISOString(),
  }
}

describe('rankPlayers', () => {
  it('ranks by total reps, highest first', () => {
    const entries = rankPlayers(
      [
        session('bin', NOW, { kind: 'reps', reps: 5 }),
        session('mom', NOW, { kind: 'reps', reps: 8 }),
        session('bin', NOW + 1, { kind: 'reps', reps: 6 }),
      ],
      { kind: 'squat' },
      'week',
      NOW,
    )
    expect(entries.map((e) => [e.playerId, e.value, e.rank])).toEqual([
      ['bin', 11, 1],
      ['mom', 8, 2],
    ])
  })

  it('ties share a rank', () => {
    const entries = rankPlayers(
      [
        session('a', NOW, { kind: 'reps', reps: 10 }),
        session('b', NOW, { kind: 'reps', reps: 10 }),
        session('c', NOW, { kind: 'reps', reps: 4 }),
      ],
      { kind: 'squat' },
      'all',
      NOW,
    )
    expect(entries.map((e) => [e.playerId, e.rank])).toEqual([
      ['a', 1],
      ['b', 1],
      ['c', 3],
    ])
  })
})
