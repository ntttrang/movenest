import { HeadObjectCommand, S3Client } from '@aws-sdk/client-s3'
import { z } from 'zod'
import { createDynamoDocumentStore } from '../lib/dynamoStore.js'
import { CoachWorkerEventSchema } from '../lib/jobs.js'
import { recordingKey } from '../lib/recordings.js'
import { FamilyRepository } from '../lib/repository.js'
import { createBedrockRuntimeClient, DEFAULT_MAX_TOKENS, DEFAULT_MODEL_ID } from './bedrock.js'
import { MAX_TURNS } from './runCoach.js'
import type { MovementStatsSource } from './tools.js'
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

/** Reports whether a recording exists; per-rep analysis arrives with PLAN P9. */
const s3MovementStats: MovementStatsSource = async (familyId, sessionId) => {
  try {
    await s3.send(
      new HeadObjectCommand({ Bucket: env.RECORDINGS_BUCKET, Key: recordingKey(familyId, sessionId) }),
    )
    return { sessionId, recording: 'present', reps: [] }
  } catch (err) {
    if (err instanceof Error && err.name === 'NotFound') {
      return { sessionId, recording: 'missing', reps: [] }
    }
    throw err
  }
}

const deps = {
  repo: new FamilyRepository(createDynamoDocumentStore(env.TABLE_NAME)),
  model: {
    bedrock: createBedrockRuntimeClient(),
    modelId: env.MODEL_ID,
    maxTokens: env.MAX_TOKENS,
    maxTurns: MAX_TURNS,
  },
  movementStats: s3MovementStats,
  now: Date.now,
}

export async function handler(event: unknown): Promise<void> {
  await processCoachJob(CoachWorkerEventSchema.parse(event), deps)
}
