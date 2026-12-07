import { InvokeCommand, LambdaClient } from '@aws-sdk/client-lambda'
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'
import { z } from 'zod'
import { createDynamoDocumentStore } from '../lib/dynamoStore.js'
import { RECORDING_UPLOAD_HEADERS, RECORDING_URL_TTL_SECONDS } from '../lib/recordings.js'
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

export const handler = createApiHandler({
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
        ContentType: RECORDING_UPLOAD_HEADERS['content-type'],
        ContentEncoding: RECORDING_UPLOAD_HEADERS['content-encoding'],
      }),
      { expiresIn: RECORDING_URL_TTL_SECONDS },
    ),
  dailyCoachQuota: env.DAILY_COACH_QUOTA,
  now: Date.now,
})
