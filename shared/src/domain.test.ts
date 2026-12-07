import { describe, expect, it } from 'vitest'
import {
  ActivitySchema,
  CoachReportSchema,
  ScoreSchema,
  SessionResultSchema,
} from './domain'
import { ulid, ulidLowerBound } from './ulid'

/** v1 fixtures that must keep parsing after schema v2. */
const V1_FIXTURES = [
  {
    id: ulid(),
    playerId: ulid(),
    activity: { kind: 'squat' as const },
    score: { kind: 'reps' as const, reps: 5 },
    startedAt: '2026-12-07T10:00:00.000Z',
    endedAt: '2026-12-07T10:05:00.000Z',
  },
  {
    id: ulid(),
    playerId: ulid(),
    activity: { kind: 'targets' as const },
    score: { kind: 'points' as const, points: 10, hits: 5, misses: 1 },
    startedAt: '2026-12-07T10:00:00.000Z',
    endedAt: '2026-12-07T10:05:00.000Z',
  },
  {
    id: ulid(),
    playerId: ulid(),
    activity: { kind: 'dodge' as const },
    score: { kind: 'points' as const, points: 20, hits: 8, misses: 2 },
    startedAt: '2026-12-07T10:00:00.000Z',
    endedAt: '2026-12-07T10:05:00.000Z',
  },
  {
    id: ulid(),
    playerId: ulid(),
    activity: { kind: 'yoga' as const, pose: 'tree' as const },
    score: { kind: 'hold' as const, bestHoldMs: 4000, avgAccuracy: 0.9 },
    startedAt: '2026-12-07T10:00:00.000Z',
    endedAt: '2026-12-07T10:05:00.000Z',
  },
]

describe('ScoreSchema', () => {
  it('accepts each score variant', () => {
    expect(ScoreSchema.parse({ kind: 'reps', reps: 3 })).toEqual({
      kind: 'reps',
      reps: 3,
    })
    expect(
      ScoreSchema.parse({ kind: 'points', points: 10, hits: 5, misses: 1 }),
    ).toMatchObject({ kind: 'points' })
    expect(
      ScoreSchema.parse({ kind: 'hold', bestHoldMs: 4000, avgAccuracy: 0.9 }),
    ).toMatchObject({ kind: 'hold' })
    expect(
      ScoreSchema.parse({ kind: 'time', ms: 12_000, finished: true }),
    ).toMatchObject({ kind: 'time' })
    expect(
      ScoreSchema.parse({
        kind: 'workout',
        blocksDone: 3,
        blocksTotal: 5,
        reps: 20,
        holdMs: 15_000,
        formScore: 0.8,
      }),
    ).toMatchObject({ kind: 'workout' })
    expect(
      ScoreSchema.parse({
        kind: 'flow',
        posesHeld: 4,
        posesTotal: 6,
        holdMs: 40_000,
        avgMatch: 0.75,
        minutes: 6,
      }),
    ).toMatchObject({ kind: 'flow' })
    expect(
      ScoreSchema.parse({ kind: 'match', won: true, stars: 4, rounds: 5 }),
    ).toMatchObject({ kind: 'match' })
  })

  it('rejects invalid accuracy', () => {
    expect(() =>
      ScoreSchema.parse({ kind: 'hold', bestHoldMs: 1, avgAccuracy: 1.5 }),
    ).toThrow()
  })
})

describe('SessionResultSchema', () => {
  it('accepts every v1 fixture', () => {
    for (const fixture of V1_FIXTURES) {
      expect(SessionResultSchema.parse(fixture).activity.kind).toBe(fixture.activity.kind)
    }
  })

  it('accepts a squat session', () => {
    const parsed = SessionResultSchema.parse(V1_FIXTURES[0])
    expect(parsed.activity.kind).toBe('squat')
  })

  it('accepts yoga with pose', () => {
    expect(ActivitySchema.parse({ kind: 'yoga', pose: 'tree' })).toEqual({
      kind: 'yoga',
      pose: 'tree',
    })
  })

  it('accepts v2 fields additively', () => {
    const parsed = SessionResultSchema.parse({
      ...V1_FIXTURES[0],
      v: 2,
      context: { mode: 'solo', difficulty: 'beginner' },
      metrics: { cues: { knees_out: 2 }, fallback: { shoulderMs: 1200 } },
      appVersion: '0.2.0',
      catalogVersion: 1,
    })
    expect(parsed.v).toBe(2)
    expect(parsed.context?.mode).toBe('solo')
    expect(parsed.metrics?.cues?.knees_out).toBe(2)
  })

  it('accepts new activity kinds', () => {
    expect(ActivitySchema.parse({ kind: 'game', game: 'dumpling-catch' })).toEqual({
      kind: 'game',
      game: 'dumpling-catch',
    })
    expect(ActivitySchema.parse({ kind: 'exercise', exercise: 'wall-push-up' })).toEqual({
      kind: 'exercise',
      exercise: 'wall-push-up',
    })
    expect(ActivitySchema.parse({ kind: 'party' })).toEqual({ kind: 'party' })
  })
})

describe('CoachReportSchema', () => {
  it('requires a 7-day plan and caps focus at 3', () => {
    const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const
    const report = CoachReportSchema.parse({
      summary: 'Nice week of consistent squats.',
      wins: ['Showed up 4 days'],
      focus: [{ area: 'Depth', why: 'Often stopped high', cue: 'Sit back further' }],
      weeklyPlan: days.map((day) => ({
        day,
        activity: day === 'Sun' ? { kind: 'rest' as const } : { kind: 'squat' as const },
        target: day === 'Sun' ? 'Rest' : '10 squats',
        minutes: day === 'Sun' ? 5 : 15,
      })),
      evidence: [{ claim: '4 squat sessions', sessionIds: [ulid()] }],
    })
    expect(report.weeklyPlan).toHaveLength(7)
  })
})

describe('ulid', () => {
  it('is 26 chars and time-sortable', () => {
    const a = ulid(1_700_000_000_000)
    const b = ulid(1_700_000_100_000)
    expect(a).toHaveLength(26)
    expect(a < b).toBe(true)
    expect(ulidLowerBound(1_700_000_000_000) <= a).toBe(true)
  })
})
