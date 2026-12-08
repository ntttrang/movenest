import { InvokeCommand, LambdaClient } from '@aws-sdk/client-lambda'
import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'
import type { APIGatewayProxyEventV2, Context } from 'aws-lambda'
import { z } from 'zod'
import { createDynamoDocumentStore } from '../lib/dynamoStore.js'
import {
  bindRequestContext,
  createApiLogger,
  createApiMetrics,
  recordClientFps,
  recordPairingConnected,
  recordPairingStarted,
  recordPlayMix,
  recordQuotaRejection,
  recordSessionsSaved,
} from '../lib/observability.js'
import {
  RECORDING_CONTENT_ENCODING,
  RECORDING_CONTENT_TYPE,
  RECORDING_URL_TTL_SECONDS,
} from '../lib/recordings.js'
import { FamilyRepository } from '../lib/repository.js'
import { createApiHandler } from './router.js'

const env = z
  .object({
    TABLE_NAME: z.string().min(1),
    RECORDINGS_BUCKET: z.string().min(1),
    COACH_WORKER_NAME: z.string().min(1),
    DAILY_COACH_QUOTA: z.coerce.number().int().positive().default(5),
  })
  .parse(process.env)

const lambda = new LambdaClient({})
const s3 = new S3Client({})
const logger = createApiLogger()
const metrics = createApiMetrics()

const route = createApiHandler({
  repo: new FamilyRepository(createDynamoDocumentStore(env.TABLE_NAME)),
  invokeWorker: async (event) => {
    await lambda.send(
      new InvokeCommand({
        FunctionName: env.COACH_WORKER_NAME,
        InvocationType: 'Event',
        Payload: new TextEncoder().encode(JSON.stringify(event)),
      }),
    )
  },
  presignRecordingPut: (key) =>
    getSignedUrl(
      s3,
      new PutObjectCommand({
        Bucket: env.RECORDINGS_BUCKET,
        Key: key,
        ContentType: RECORDING_CONTENT_TYPE,
        ContentEncoding: RECORDING_CONTENT_ENCODING,
        // Exact ContentLength is not signed so variable-size uploads work;
        // IAM NumericLessThanEquals on s3:content-length enforces MAX_RECORDING_BYTES.
      }),
      { expiresIn: RECORDING_URL_TTL_SECONDS },
    ),
  presignRecordingGet: (key) =>
    getSignedUrl(
      s3,
      new GetObjectCommand({
        Bucket: env.RECORDINGS_BUCKET,
        Key: key,
      }),
      { expiresIn: RECORDING_URL_TTL_SECONDS },
    ),
  dailyCoachQuota: env.DAILY_COACH_QUOTA,
  now: Date.now,
  metrics: {
    sessionsSaved: (count) => recordSessionsSaved(metrics, count),
    playMix: (family) => recordPlayMix(metrics, family),
    clientFps: (tier, fps) => recordClientFps(metrics, tier, fps),
    pairingStarted: () => recordPairingStarted(metrics),
    pairingConnected: () => recordPairingConnected(metrics),
    quotaRejected: () => recordQuotaRejection(metrics),
  },
})

export async function handler(
  event: APIGatewayProxyEventV2,
  context: Context,
): Promise<ReturnType<typeof route>> {
  metrics.clearMetrics()
  const correlationId = bindRequestContext(logger, context, {
    routeKey: event.routeKey,
  })
  try {
    const result = await route(event)
    logger.info('request_complete', {
      correlationId,
      routeKey: event.routeKey,
      statusCode: result.statusCode,
    })
    return result
  } catch (err) {
    logger.error('request_failed', { correlationId, err })
    throw err
  } finally {
    metrics.publishStoredMetrics()
  }
}
