import { describe, expect, it } from 'vitest'
import { session } from '../testing/fakes.js'
import { rankPlayers } from './leaderboard.js'

// Monday 2026-12-07 10:00 in Asia/Saigon (UTC+7).
const NOW = Date.parse('2026-12-07T03:00:00.000Z')
const squat = { kind: 'squat' } as const

describe('rankPlayers', () => {
  it('ranks by total reps for the activity, highest first', () => {
    const entries = rankPlayers(
      [
        session('bin', NOW, { kind: 'reps', reps: 5 }),
        session('mom', NOW, { kind: 'reps', reps: 8 }),
        session('bin', NOW, { kind: 'reps', reps: 6 }),
        session('mom', NOW, { kind: 'points', points: 500, hits: 50, misses: 0 }, { kind: 'targets' }),
      ],
      squat,
      'week',
      NOW,
    )
    expect(entries).toEqual([
      { rank: 1, playerId: 'bin', value: 11, sessions: 2 },
      { rank: 2, playerId: 'mom', value: 8, sessions: 1 },
    ])
  })

  it('gives tied players the same rank and skips the next', () => {
    const entries = rankPlayers(
      [
        session('a', NOW, { kind: 'reps', reps: 10 }),
        session('b', NOW, { kind: 'reps', reps: 10 }),
        session('c', NOW, { kind: 'reps', reps: 4 }),
      ],
      squat,
      'all',
      NOW,
    )
    expect(entries.map((e) => [e.playerId, e.rank])).toEqual([
      ['a', 1],
      ['b', 1],
      ['c', 3],
    ])
  })

  it('starts the week at Monday 00:00 Asia/Saigon', () => {
    const sundayNightSaigon = Date.parse('2026-12-06T16:30:00.000Z') // Sun 23:30 +07
    const mondayMorningSaigon = Date.parse('2026-12-06T17:30:00.000Z') // Mon 00:30 +07
    const sessions = [
      session('late', sundayNightSaigon, { kind: 'reps', reps: 50 }),
      session('early', mondayMorningSaigon, { kind: 'reps', reps: 5 }),
    ]

    expect(rankPlayers(sessions, squat, 'week', NOW).map((e) => e.playerId)).toEqual(['early'])
    expect(rankPlayers(sessions, squat, 'all', NOW).map((e) => e.playerId)).toEqual(['late', 'early'])
  })

  it('returns no entries for an empty week', () => {
    const lastWeek = NOW - 8 * 24 * 60 * 60 * 1000
    expect(rankPlayers([session('a', lastWeek)], squat, 'week', NOW)).toEqual([])
  })

  it('keeps the best yoga hold for the requested pose instead of summing', () => {
    const tree = { kind: 'yoga', pose: 'tree' } as const
    const entries = rankPlayers(
      [
        session('a', NOW, { kind: 'hold', bestHoldMs: 8000, avgAccuracy: 0.9 }, tree),
        session('a', NOW, { kind: 'hold', bestHoldMs: 12000, avgAccuracy: 0.9 }, tree),
        session('b', NOW, { kind: 'hold', bestHoldMs: 30000, avgAccuracy: 0.9 }, { kind: 'yoga', pose: 'chair' }),
      ],
      tree,
      'week',
      NOW,
    )
    expect(entries).toEqual([{ rank: 1, playerId: 'a', value: 12000, sessions: 2 }])
  })
})
