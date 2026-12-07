import { S3Client } from '@aws-sdk/client-s3'
import type { Context } from 'aws-lambda'
import { z } from 'zod'
import { createDynamoDocumentStore } from '../lib/dynamoStore.js'
import { CoachWorkerEventSchema } from '../lib/jobs.js'
import {
  bindRequestContext,
  createCoachLogger,
  createCoachMetrics,
  recordBedrockTokens,
  recordCoachFailure,
  recordCoachLatency,
  recordCoachSuccess,
} from '../lib/observability.js'
import { FamilyRepository } from '../lib/repository.js'
import { createBedrockRuntimeClient, DEFAULT_MAX_TOKENS, DEFAULT_MODEL_ID } from './bedrock.js'
import { createS3MovementStats } from './movement.js'
import { MAX_TURNS } from './runCoach.js'
import { processCoachJob } from './worker.js'

const env = z
  .object({
    TABLE_NAME: z.string().min(1),
    RECORDINGS_BUCKET: z.string().min(1),
    MODEL_ID: z.string().min(1).default(DEFAULT_MODEL_ID),
    MAX_TOKENS: z.coerce.number().int().min(256).max(8192).default(DEFAULT_MAX_TOKENS),
  })
  .parse(process.env)

const s3 = new S3Client({})
const logger = createCoachLogger()
const metrics = createCoachMetrics()

const deps = {
  repo: new FamilyRepository(createDynamoDocumentStore(env.TABLE_NAME)),
  model: {
    bedrock: createBedrockRuntimeClient(),
    modelId: env.MODEL_ID,
    maxTokens: env.MAX_TOKENS,
    maxTurns: MAX_TURNS,
  },
  movementStats: createS3MovementStats(s3, env.RECORDINGS_BUCKET),
  now: Date.now,
  onJobFinished: (outcome: {
    status: 'done' | 'failed'
    latencyMs: number
    usage?: { inputTokens: number; outputTokens: number; toolCalls: number }
  }) => {
    recordCoachLatency(metrics, outcome.latencyMs)
    if (outcome.status === 'done') {
      recordCoachSuccess(metrics)
      if (outcome.usage) {
        recordBedrockTokens(metrics, outcome.usage.inputTokens, outcome.usage.outputTokens)
      }
    } else {
      recordCoachFailure(metrics)
    }
  },
}

export async function handler(event: unknown, context: Context): Promise<void> {
  metrics.clearMetrics()
  const parsed = CoachWorkerEventSchema.parse(event)
  const correlationId = bindRequestContext(logger, context, {
    familyId: parsed.familyId,
    jobId: parsed.jobId,
  })
  const started = Date.now()
  try {
    logger.info('coach_job_start', { correlationId, jobId: parsed.jobId })
    await processCoachJob(parsed, deps)
    logger.info('coach_job_complete', {
      correlationId,
      jobId: parsed.jobId,
      latencyMs: Date.now() - started,
    })
  } catch (err) {
    recordCoachFailure(metrics)
    logger.error('coach_job_error', { correlationId, err })
    throw err
  } finally {
    metrics.publishStoredMetrics()
  }
}
