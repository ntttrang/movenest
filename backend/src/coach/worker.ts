import { asFamilyId, asJobId } from '@movenest/shared'
import type { CoachJob, CoachWorkerEvent } from '../lib/jobs.js'
import type { FamilyRepository } from '../lib/repository.js'
import { runPlanLab } from './planLab.js'
import { CoachError, runCoachReport, type ModelConfig } from './runCoach.js'
import type { MovementStatsSource } from './tools.js'

export interface WorkerDeps {
  repo: FamilyRepository
  model: ModelConfig
  movementStats: MovementStatsSource
  now: () => number
  onJobFinished?: (outcome: {
    status: 'done' | 'failed'
    latencyMs: number
    usage?: { inputTokens: number; outputTokens: number; toolCalls: number }
  }) => void
}

/**
 * Finishes one pending coach job. A duplicate or retried event finds the job
 * already done or failed and returns without calling Bedrock again. The worker
 * writes only this JOB# item (IAM cannot scope sort keys, so code does).
 */
export async function processCoachJob(event: CoachWorkerEvent, deps: WorkerDeps): Promise<void> {
  const familyId = asFamilyId(event.familyId)
  const job = await deps.repo.getJob(familyId, asJobId(event.jobId))
  if (!job || job.status !== 'pending') return

  const started = deps.now()
  const run = {
    model: deps.model,
    repo: deps.repo,
    familyId,
    playerId: job.input.playerId,
    days: job.input.days,
    nowMs: started,
    movementStats: deps.movementStats,
  }
  const base = { input: job.input, jobId: job.jobId, createdAt: job.createdAt }
  let finished: CoachJob
  try {
    if (job.kind === 'report') {
      const { report, usage } = await runCoachReport(run)
      finished = { ...base, kind: 'report', status: 'done', result: report, usage }
    } else {
      const { result, usage } = await runPlanLab(run)
      finished = { ...base, kind: 'planLab', status: 'done', result, usage }
    }
  } catch (err) {
    console.error('coach job failed', { jobId: job.jobId, err })
    const error =
      err instanceof CoachError ? err.message : 'The coach is unavailable right now. Please try again later.'
    finished =
      job.kind === 'report'
        ? { ...base, kind: 'report', status: 'failed', error }
        : { ...base, kind: 'planLab', status: 'failed', error }
  }
  await deps.repo.updateJob(familyId, finished)
  deps.onJobFinished?.({
    status: finished.status === 'done' ? 'done' : 'failed',
    latencyMs: Math.max(0, deps.now() - started),
    usage: finished.status === 'done' ? finished.usage : undefined,
  })
}
