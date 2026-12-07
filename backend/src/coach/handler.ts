import {
  asFamilyId,
  asJobId,
  asPlayerId,
  type CoachReport,
  type Job,
  type PlanLabResult,
} from '@movenest/shared'
import { createDynamoDocumentStore } from '../lib/dynamoStore.js'
import {
  FamilyRepository,
  InMemoryDocumentStore,
} from '../lib/repository.js'
import { createBedrockRuntimeClient } from './bedrock.js'
import { runCoachJob } from './runCoach.js'
import { runPlanLab } from './planLab.js'

export interface CoachEvent {
  familyId: string
  jobId: string
  kind: 'coach' | 'plan-lab'
  playerId: string
  days: number
}

function defaultRepo(): FamilyRepository {
  const tableName = process.env.TABLE_NAME
  if (tableName) {
    return new FamilyRepository(createDynamoDocumentStore(tableName))
  }
  return new FamilyRepository(new InMemoryDocumentStore())
}

/** Lambda entry for async coach / plan-lab jobs. */
export async function handler(event: CoachEvent): Promise<void> {
  await processCoachEvent(event, {
    repo: defaultRepo(),
    bedrock: createBedrockRuntimeClient(),
  })
}

export async function processCoachEvent(
  event: CoachEvent,
  deps: {
    repo: FamilyRepository
    bedrock: import('./bedrock.js').BedrockClient
    modelId?: string
  },
): Promise<Job<CoachReport | PlanLabResult>> {
  const familyId = asFamilyId(event.familyId)
  const jobId = asJobId(event.jobId)
  const playerId = asPlayerId(event.playerId)

  try {
    if (event.kind === 'plan-lab') {
      const result = await runPlanLab(
        { familyId, playerId, days: event.days },
        deps,
      )
      const job: Job<PlanLabResult> = {
        status: 'done',
        jobId,
        createdAt: new Date().toISOString(),
        result: result.result,
        usage: result.usage,
      }
      await deps.repo.updateJob(familyId, job)
      return job
    }

    const result = await runCoachJob(
      { familyId, jobId, playerId, days: event.days },
      deps,
    )
    const job: Job<CoachReport> = {
      status: 'done',
      jobId,
      createdAt: new Date().toISOString(),
      result: result.report,
      usage: result.usage,
    }
    await deps.repo.updateJob(familyId, job)
    return job
  } catch (err) {
    const job: Job<CoachReport> = {
      status: 'failed',
      jobId,
      createdAt: new Date().toISOString(),
      error: err instanceof Error ? err.message : 'unknown',
    }
    await deps.repo.updateJob(familyId, job)
    return job
  }
}
