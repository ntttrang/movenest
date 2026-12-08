import { GetObjectCommand, S3Client } from '@aws-sdk/client-s3'
import {
  analyzeMovement,
  decodeAnyRecording,
  repStats,
  type FamilyId,
  type SessionId,
} from '@movenest/shared'
import { gunzipSync } from 'node:zlib'
import { recordingKey } from '../lib/recordings.js'
import type { MovementStats, MovementStatsSource } from './tools.js'

async function bodyToBuffer(body: unknown): Promise<Buffer> {
  if (!body) return Buffer.alloc(0)
  if (Buffer.isBuffer(body)) return body
  if (body instanceof Uint8Array) return Buffer.from(body)
  if (typeof (body as { transformToByteArray?: () => Promise<Uint8Array> }).transformToByteArray === 'function') {
    return Buffer.from(await (body as { transformToByteArray: () => Promise<Uint8Array> }).transformToByteArray())
  }
  // Node.js Readable
  const chunks: Buffer[] = []
  for await (const chunk of body as AsyncIterable<Uint8Array>) {
    chunks.push(Buffer.from(chunk))
  }
  return Buffer.concat(chunks)
}

/** Reads a gzipped landmark recording from S3 and returns per-rep depth/tempo. */
export function createS3MovementStats(
  s3: S3Client,
  bucket: string,
): MovementStatsSource {
  return async (familyId: FamilyId, sessionId: SessionId): Promise<MovementStats> => {
    const key = recordingKey(familyId, sessionId)
    try {
      const obj = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key }))
      const gz = await bodyToBuffer(obj.Body)
      const json = gunzipSync(gz).toString('utf8')
      const recording = decodeAnyRecording(json)
      const reps = recording.v === 1 ? repStats(recording).reps : []
      const analysis = analyzeMovement(recording)
      return {
        sessionId,
        recording: 'present',
        reps,
        activityKey: analysis.activityKey,
        analyzer: analysis.analyzer,
        summary: analysis.summary,
      }
    } catch (err) {
      const name = err instanceof Error ? err.name : ''
      const httpStatus = (err as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode
      if (name === 'NoSuchKey' || name === 'NotFound' || httpStatus === 404) {
        return { sessionId, recording: 'missing', reps: [] }
      }
      throw err
    }
  }
}
