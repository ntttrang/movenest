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

  it('ranks time scores lower-better with min combine', () => {
    const activity = { kind: 'game' as const, game: 'rooftop-rush' as const }
    const entries = rankPlayers(
      [
        session('fast', NOW, { kind: 'time', ms: 45_000, finished: true }, activity),
        session('slow', NOW, { kind: 'time', ms: 60_000, finished: true }, activity),
        session('fast', NOW + 1, { kind: 'time', ms: 50_000, finished: true }, activity),
      ],
      'game:rooftop-rush',
      'all',
      NOW,
    )
    expect(entries.map((e) => [e.playerId, e.value, e.rank])).toEqual([
      ['fast', 45_000, 1],
      ['slow', 60_000, 2],
    ])
  })

  it('ranks match stars higher-better with sum combine', () => {
    const activity = { kind: 'party' as const }
    const entries = rankPlayers(
      [
        session('a', NOW, { kind: 'match', won: true, stars: 3, rounds: 5 }, activity),
        session('b', NOW, { kind: 'match', won: false, stars: 2, rounds: 5 }, activity),
        session('a', NOW + 1, { kind: 'match', won: true, stars: 4, rounds: 5 }, activity),
      ],
      'party:nest-party',
      'all',
      NOW,
    )
    expect(entries.map((e) => [e.playerId, e.value, e.rank])).toEqual([
      ['a', 7, 1],
      ['b', 2, 2],
    ])
  })

  it('ranks flow avgMatch higher-better with max combine', () => {
    const activity = { kind: 'flow' as const, session: 'sunrise-stretch' as const }
    const flow = (
      avgMatch: number,
    ): SessionResult['score'] => ({
      kind: 'flow',
      posesHeld: 5,
      posesTotal: 6,
      holdMs: 30_000,
      avgMatch,
      minutes: 6,
    })
    const entries = rankPlayers(
      [
        session('a', NOW, flow(0.7), activity),
        session('b', NOW, flow(0.9), activity),
        session('a', NOW + 1, flow(0.85), activity),
      ],
      'flow:sunrise-stretch',
      'all',
      NOW,
    )
    expect(entries.map((e) => [e.playerId, e.value, e.rank])).toEqual([
      ['b', 0.9, 1],
      ['a', 0.85, 2],
    ])
  })

  it('treats v1 squat and v2 exercise:squat as the same board', () => {
    const entries = rankPlayers(
      [
        session('a', NOW, { kind: 'reps', reps: 5 }, { kind: 'squat' }),
        session('a', NOW + 1, { kind: 'reps', reps: 3 }, {
          kind: 'exercise',
          exercise: 'squat',
        }),
      ],
      'exercise:squat',
      'all',
      NOW,
    )
    expect(entries).toEqual([{ rank: 1, playerId: 'a', value: 8, sessions: 2 }])
  })
})
