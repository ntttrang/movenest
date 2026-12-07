import {
  encodeRecording,
  packPose,
  createEmptyRecording,
  asFamilyId,
  asSessionId,
} from '@movenest/shared'
import { gzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { createS3MovementStats } from './movement.js'

function standing() {
  const points = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 1 }))
  points[23] = { x: 0.4, y: 0.3, visibility: 1 }
  points[25] = { x: 0.4, y: 0.55, visibility: 1 }
  points[27] = { x: 0.4, y: 0.8, visibility: 1 }
  points[24] = { x: 0.6, y: 0.3, visibility: 1 }
  points[26] = { x: 0.6, y: 0.55, visibility: 1 }
  points[28] = { x: 0.6, y: 0.8, visibility: 1 }
  return points
}

function deep() {
  const points = standing()
  points[23] = { x: 0.4, y: 0.45, visibility: 1 }
  points[25] = { x: 0.55, y: 0.55, visibility: 1 }
  points[27] = { x: 0.4, y: 0.65, visibility: 1 }
  points[24] = { x: 0.6, y: 0.45, visibility: 1 }
  points[26] = { x: 0.45, y: 0.55, visibility: 1 }
  points[28] = { x: 0.6, y: 0.65, visibility: 1 }
  return points
}

describe('createS3MovementStats', () => {
  it('returns present + rep stats when the object exists', async () => {
    let rec = createEmptyRecording()
    const timeline: Array<[number, ReturnType<typeof standing>]> = []
    for (let t = 0; t <= 200; t += 20) timeline.push([t, standing()])
    for (let t = 220; t <= 500; t += 20) timeline.push([t, deep()])
    for (let t = 520; t <= 700; t += 20) timeline.push([t, standing()])
    for (const [t, pose] of timeline) {
      rec = {
        ...rec,
        frames: [...rec.frames, { t, poses: [packPose(pose)] }],
      }
    }
    const body = gzipSync(Buffer.from(encodeRecording(rec), 'utf8'))
    const s3 = {
      send: async () => ({ Body: body }),
    }
    const stats = createS3MovementStats(s3 as never, 'bucket')
    const result = await stats(asFamilyId('fam'), asSessionId('sess'))
    expect(result.recording).toBe('present')
    expect(result.reps.length).toBe(1)
    expect(result.reps[0]!.depthDeg).toBeLessThan(110)
  })

  it('returns missing when S3 says NotFound', async () => {
    const s3 = {
      send: async () => {
        const err = new Error('missing')
        err.name = 'NotFound'
        throw err
      },
    }
    const stats = createS3MovementStats(s3 as never, 'bucket')
    await expect(stats(asFamilyId('fam'), asSessionId('sess'))).resolves.toEqual({
      sessionId: 'sess',
      recording: 'missing',
      reps: [],
    })
  })
})
