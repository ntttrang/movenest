import { z } from 'zod'
import type {
  CoachReport,
  Job,
  JobId,
  PlanLabResult,
  PlanStrategy,
  PlayerId,
} from '@movenest/shared'

export interface DroppedPlan {
  strategy: PlanStrategy
  issues: string[]
}

/** Plan Lab output plus the candidates the deterministic checks rejected. */
export type PlanLabOutcome = PlanLabResult & { dropped: DroppedPlan[] }

export interface CoachJobInput {
  playerId: PlayerId
  days: number
}

export type CoachJob =
  | ({ kind: 'report'; input: CoachJobInput } & Job<CoachReport>)
  | ({ kind: 'planLab'; input: CoachJobInput } & Job<PlanLabOutcome>)

export type CoachJobKind = CoachJob['kind']

/** Async payload from api to coachWorker. The job item in DynamoDB is the source of truth. */
export const CoachWorkerEventSchema = z.object({
  familyId: z.string().min(1),
  jobId: z.string().min(1),
})
export type CoachWorkerEvent = z.infer<typeof CoachWorkerEventSchema>

/**
 * Longer than the worker can possibly run (async event age + Lambda timeout),
 * so a job still pending after this was lost to a crash or a dropped event.
 */
export const STALE_PENDING_MS = 10 * 60 * 1000

/** The Job<T> a client sees: internal fields dropped, lost jobs reported as failed. */
export function publicJob(
  job: CoachJob,
  nowMs: number,
): Job<CoachReport> | Job<PlanLabOutcome> {
  const { kind: _kind, input: _input, ...rest } = job
  if (
    rest.status === 'pending' &&
    nowMs - Date.parse(rest.createdAt) > STALE_PENDING_MS
  ) {
    return {
      status: 'failed',
      jobId: rest.jobId as JobId,
      createdAt: rest.createdAt,
      error: 'Coach job timed out. Please try again.',
    }
  }
  return rest
}
