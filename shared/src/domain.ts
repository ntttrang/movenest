import { z } from 'zod'
import type { FamilyId, JobId, PlayerId, SessionId } from './ids.js'

export type YogaPoseId = 'tree' | 'warrior2' | 'chair'

export type Activity =
  | { kind: 'squat' }
  | { kind: 'targets' }
  | { kind: 'dodge' }
  | { kind: 'yoga'; pose: YogaPoseId }

export type Score =
  | { kind: 'reps'; reps: number }
  | { kind: 'points'; points: number; hits: number; misses: number }
  | { kind: 'hold'; bestHoldMs: number; avgAccuracy: number }

export interface SessionResult {
  id: SessionId
  playerId: PlayerId
  activity: Activity
  score: Score
  startedAt: string
  endedAt: string
  recordingKey?: string
}

export interface Player {
  id: PlayerId
  name: string
  color: string
  createdAt: string
}

export interface CoachFocus {
  area: string
  why: string
  cue: string
}

export interface WeeklyPlanDay {
  day: 'Mon' | 'Tue' | 'Wed' | 'Thu' | 'Fri' | 'Sat' | 'Sun'
  activity: Activity | { kind: 'rest' }
  target: string
  minutes: number
}

export interface CoachEvidence {
  claim: string
  sessionIds: SessionId[]
}

export interface CoachReport {
  summary: string
  wins: string[]
  focus: CoachFocus[]
  weeklyPlan: WeeklyPlanDay[]
  evidence: CoachEvidence[]
}

export type PlanStrategy = 'consistency' | 'challenge' | 'play-first'

export interface PlanCandidate {
  strategy: PlanStrategy
  plan: WeeklyPlanDay[]
  scores: {
    adherence: number
    progression: number
    balance: number
    fun: number
  }
  rationale: string
}

export interface PlanLabResult {
  candidates: PlanCandidate[]
  recommended: PlanStrategy
  comparison: string
}

export type JobStatus = 'pending' | 'done' | 'failed'

export type Job<T> =
  | { status: 'pending'; jobId: JobId; createdAt: string }
  | {
      status: 'done'
      jobId: JobId
      createdAt: string
      result: T
      usage: { inputTokens: number; outputTokens: number; toolCalls: number }
    }
  | { status: 'failed'; jobId: JobId; createdAt: string; error: string }

export interface FamilyContext {
  familyId: FamilyId
}

export const YogaPoseIdSchema = z.enum(['tree', 'warrior2', 'chair'])

export const ActivitySchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('squat') }),
  z.object({ kind: z.literal('targets') }),
  z.object({ kind: z.literal('dodge') }),
  z.object({ kind: z.literal('yoga'), pose: YogaPoseIdSchema }),
])

export const ScoreSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('reps'),
    reps: z.number().int().nonnegative(),
  }),
  z.object({
    kind: z.literal('points'),
    points: z.number().int().nonnegative(),
    hits: z.number().int().nonnegative(),
    misses: z.number().int().nonnegative(),
  }),
  z.object({
    kind: z.literal('hold'),
    bestHoldMs: z.number().nonnegative(),
    avgAccuracy: z.number().min(0).max(1),
  }),
])

export const SessionResultSchema = z.object({
  id: z.string().min(1),
  playerId: z.string().min(1),
  activity: ActivitySchema,
  score: ScoreSchema,
  startedAt: z.string().datetime(),
  endedAt: z.string().datetime(),
  recordingKey: z.string().min(1).optional(),
})

export const PlayerSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1).max(40),
  color: z.string().min(1),
  createdAt: z.string().datetime(),
})

export const CoachReportSchema = z.object({
  summary: z.string().min(1).max(800),
  wins: z.array(z.string().min(1)).max(5),
  focus: z
    .array(
      z.object({
        area: z.string().min(1),
        why: z.string().min(1),
        cue: z.string().min(1),
      }),
    )
    .max(3),
  weeklyPlan: z
    .array(
      z.object({
        day: z.enum(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']),
        activity: z.union([
          ActivitySchema,
          z.object({ kind: z.literal('rest') }),
        ]),
        target: z.string().min(1),
        minutes: z.number().int().positive().max(120),
      }),
    )
    .length(7),
  evidence: z.array(
    z.object({
      claim: z.string().min(1),
      sessionIds: z.array(z.string().min(1)).min(1),
    }),
  ),
})

export const CreatePlayerBodySchema = z.object({
  name: z.string().min(1).max(40),
  color: z.string().min(1).optional(),
})

export const CreateSessionBodySchema = SessionResultSchema

export const CreateCoachJobBodySchema = z.object({
  playerId: z.string().min(1),
  days: z.number().int().positive().max(90).default(14),
})

export const CreatePlanLabBodySchema = z.object({
  playerId: z.string().min(1),
  days: z.number().int().positive().max(90).default(21),
})
