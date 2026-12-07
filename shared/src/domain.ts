import { z } from 'zod'
import {
  EXERCISE_IDS,
  FLOW_SESSION_IDS,
  GAME_IDS,
  WORKOUT_IDS,
  YOGA_POSE_IDS,
  type ExerciseId,
  type FlowSessionId,
  type GameId,
  type WorkoutId,
  type YogaPoseId,
} from './catalog.js'
import type { ActivityKey } from './catalog.js'
import type { FamilyId, JobId, MatchId, PlayerId, SessionId } from './ids.js'

export type Difficulty = 'beginner' | 'intermediate' | 'advanced'

/** Form-cue ids counted in SessionMetrics (extensible string union). */
export type CueId =
  | 'sit_lower'
  | 'knees_out'
  | 'chest_up'
  | 'step_back'
  | 'knee_over_ankle'
  | 'arms_up'
  | 'feet_wider'
  | 'knees_higher'
  | 'keep_going'
  | 'stand_tall'
  | 'stay_still'
  | 'body_line'
  | 'go_lower'
  | 'hinge_hips'
  | (string & {})

export type Activity =
  | { kind: 'squat' }
  | { kind: 'targets' }
  | { kind: 'dodge' }
  | { kind: 'yoga'; pose: YogaPoseId }
  | { kind: 'game'; game: GameId }
  | { kind: 'exercise'; exercise: ExerciseId }
  | { kind: 'workout'; workout: WorkoutId }
  | { kind: 'flow'; session: FlowSessionId }
  | { kind: 'party' }

export type Score =
  | { kind: 'reps'; reps: number }
  | { kind: 'points'; points: number; hits: number; misses: number }
  | { kind: 'hold'; bestHoldMs: number; avgAccuracy: number }
  | { kind: 'time'; ms: number; finished: boolean }
  | {
      kind: 'workout'
      blocksDone: number
      blocksTotal: number
      reps: number
      holdMs: number
      formScore: number
    }
  | {
      kind: 'flow'
      posesHeld: number
      posesTotal: number
      holdMs: number
      avgMatch: number
      minutes: number
    }
  | { kind: 'match'; won: boolean; stars: number; rounds: number }

export interface SessionContext {
  mode: 'solo' | 'versus' | 'vs-ai' | 'co-op'
  matchId?: MatchId
  sequenceId?: string
  difficulty?: Difficulty
  seed?: number
}

export interface SessionMetrics {
  reps?: Array<{ t: number; depthL?: number; tempoMs?: number }>
  holds?: Array<{ key: ActivityKey; ms: number; avgMatch: number; swayLps: number }>
  cues?: Partial<Record<CueId, number>>
  fallback?: { shoulderMs: number }
}

export interface SessionResult {
  id: SessionId
  playerId: PlayerId
  activity: Activity
  score: Score
  startedAt: string
  endedAt: string
  recordingKey?: string
  /** Absent = v1. */
  v?: 2
  context?: SessionContext
  metrics?: SessionMetrics
  appVersion?: string
  catalogVersion?: number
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

export const DifficultySchema = z.enum(['beginner', 'intermediate', 'advanced'])

export const YogaPoseIdSchema = z.enum(YOGA_POSE_IDS)
export const GameIdSchema = z.enum(GAME_IDS)
export const ExerciseIdSchema = z.enum(EXERCISE_IDS)
export const WorkoutIdSchema = z.enum(WORKOUT_IDS)
export const FlowSessionIdSchema = z.enum(FLOW_SESSION_IDS)

export const ActivitySchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('squat') }),
  z.object({ kind: z.literal('targets') }),
  z.object({ kind: z.literal('dodge') }),
  z.object({ kind: z.literal('yoga'), pose: YogaPoseIdSchema }),
  z.object({ kind: z.literal('game'), game: GameIdSchema }),
  z.object({ kind: z.literal('exercise'), exercise: ExerciseIdSchema }),
  z.object({ kind: z.literal('workout'), workout: WorkoutIdSchema }),
  z.object({ kind: z.literal('flow'), session: FlowSessionIdSchema }),
  z.object({ kind: z.literal('party') }),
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
  z.object({
    kind: z.literal('time'),
    ms: z.number().nonnegative(),
    finished: z.boolean(),
  }),
  z.object({
    kind: z.literal('workout'),
    blocksDone: z.number().int().nonnegative(),
    blocksTotal: z.number().int().positive(),
    reps: z.number().int().nonnegative(),
    holdMs: z.number().nonnegative(),
    formScore: z.number().min(0).max(1),
  }),
  z.object({
    kind: z.literal('flow'),
    posesHeld: z.number().int().nonnegative(),
    posesTotal: z.number().int().positive(),
    holdMs: z.number().nonnegative(),
    avgMatch: z.number().min(0).max(1),
    minutes: z.number().nonnegative(),
  }),
  z.object({
    kind: z.literal('match'),
    won: z.boolean(),
    stars: z.number().int().nonnegative(),
    rounds: z.number().int().positive(),
  }),
])

export const SessionContextSchema = z.object({
  mode: z.enum(['solo', 'versus', 'vs-ai', 'co-op']),
  matchId: z.string().min(1).optional(),
  sequenceId: z.string().min(1).optional(),
  difficulty: DifficultySchema.optional(),
  seed: z.number().int().optional(),
})

export const SessionMetricsSchema = z.object({
  reps: z
    .array(
      z.object({
        t: z.number(),
        depthL: z.number().optional(),
        tempoMs: z.number().optional(),
      }),
    )
    .max(60)
    .optional(),
  holds: z
    .array(
      z.object({
        key: z.string().min(1),
        ms: z.number().nonnegative(),
        avgMatch: z.number().min(0).max(1),
        swayLps: z.number().nonnegative(),
      }),
    )
    .optional(),
  cues: z.record(z.string(), z.number().nonnegative()).optional(),
  fallback: z.object({ shoulderMs: z.number().nonnegative() }).optional(),
})

export const SessionResultSchema = z.object({
  id: z.string().min(1),
  playerId: z.string().min(1),
  activity: ActivitySchema,
  score: ScoreSchema,
  startedAt: z.string().datetime(),
  endedAt: z.string().datetime(),
  recordingKey: z.string().min(1).optional(),
  v: z.literal(2).optional(),
  context: SessionContextSchema.optional(),
  metrics: SessionMetricsSchema.optional(),
  appVersion: z.string().min(1).optional(),
  catalogVersion: z.number().int().nonnegative().optional(),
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
