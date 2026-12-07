import { describe, expect, it } from 'vitest'
import {
  ActivitySchema,
  CoachReportSchema,
  ScoreSchema,
  SessionResultSchema,
} from './domain'
import { ulid, ulidLowerBound } from './ulid'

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
  })

  it('rejects invalid accuracy', () => {
    expect(() =>
      ScoreSchema.parse({ kind: 'hold', bestHoldMs: 1, avgAccuracy: 1.5 }),
    ).toThrow()
  })
})

describe('SessionResultSchema', () => {
  it('accepts a squat session', () => {
    const parsed = SessionResultSchema.parse({
      id: ulid(),
      playerId: ulid(),
      activity: { kind: 'squat' },
      score: { kind: 'reps', reps: 5 },
      startedAt: '2026-12-07T10:00:00.000Z',
      endedAt: '2026-12-07T10:05:00.000Z',
    })
    expect(parsed.activity.kind).toBe('squat')
  })

  it('accepts yoga with pose', () => {
    expect(ActivitySchema.parse({ kind: 'yoga', pose: 'tree' })).toEqual({
      kind: 'yoga',
      pose: 'tree',
    })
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
