import { describe, expect, it } from 'vitest'
import {
  appendRecordingFrame,
  createEmptyRecording,
  decodeRecording,
  encodeRecording,
  estimateUncompressedBytes,
  packPose,
  unpackPose,
  MAX_RECORDING_BYTES,
} from './recording.js'
import { repStats } from './movement.js'

function standingPose() {
  // Vertical hip→knee→ankle ≈ 180°.
  const points = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 1 }))
  points[23] = { x: 0.4, y: 0.3, visibility: 1 }
  points[25] = { x: 0.4, y: 0.55, visibility: 1 }
  points[27] = { x: 0.4, y: 0.8, visibility: 1 }
  points[24] = { x: 0.6, y: 0.3, visibility: 1 }
  points[26] = { x: 0.6, y: 0.55, visibility: 1 }
  points[28] = { x: 0.6, y: 0.8, visibility: 1 }
  return points
}

function deepPose() {
  // Knee pushed forward so hip–knee–ankle ≈ 70°.
  const points = standingPose()
  points[23] = { x: 0.4, y: 0.45, visibility: 1 }
  points[25] = { x: 0.55, y: 0.55, visibility: 1 }
  points[27] = { x: 0.4, y: 0.65, visibility: 1 }
  points[24] = { x: 0.6, y: 0.45, visibility: 1 }
  points[26] = { x: 0.45, y: 0.55, visibility: 1 }
  points[28] = { x: 0.6, y: 0.65, visibility: 1 }
  return points
}

describe('recording encode/decode', () => {
  it('round-trips a compact recording with quantized landmarks', () => {
    let rec = createEmptyRecording()
    rec = appendRecordingFrame(rec, 0, [standingPose()])
    rec = appendRecordingFrame(rec, 120, [deepPose()])
    const raw = encodeRecording(rec)
    const decoded = decodeRecording(raw)
    expect(decoded.v).toBe(1)
    expect(decoded.frames).toHaveLength(2)
    expect(decoded.frames[1]!.t).toBe(120)
    const pose = unpackPose(decoded.frames[0]!.poses[0]!)
    expect(pose[23]!.x).toBeCloseTo(0.4, 3)
    expect(pose[23]!.y).toBeCloseTo(0.3, 3)
  })

  it('packs and unpacks landmark arrays losslessly at 3 decimals', () => {
    const packed = packPose([{ x: 0.1234, y: 0.5678, visibility: 0.91 }])
    const [first] = unpackPose(packed)
    expect(first).toEqual({ x: 0.123, y: 0.568, visibility: 0.91 })
  })

  it('samples at the configured rate and respects the uncompressed size cap', () => {
    let rec = createEmptyRecording()
    rec = appendRecordingFrame(rec, 0, [standingPose()])
    rec = appendRecordingFrame(rec, 50, [standingPose()]) // within 10 Hz interval → dropped
    expect(rec.frames).toHaveLength(1)
    rec = appendRecordingFrame(rec, 100, [standingPose()])
    expect(rec.frames).toHaveLength(2)

    // Force the size cap by pretending the budget is tiny.
    const capped = appendRecordingFrame(rec, 200, [standingPose()], {
      maxUncompressedBytes: estimateUncompressedBytes(rec),
    })
    expect(capped.frames).toHaveLength(2)
    expect(MAX_RECORDING_BYTES).toBeGreaterThan(1000)
  })
})

describe('repStats', () => {
  it('reports depth and tempo for a synthetic squat sequence', () => {
    let rec = createEmptyRecording()
    // Enough frames for EMA smoothing to cross the squat thresholds twice.
    const timeline: Array<[number, ReturnType<typeof standingPose>]> = []
    for (let t = 0; t <= 200; t += 20) timeline.push([t, standingPose()])
    for (let t = 220; t <= 500; t += 20) timeline.push([t, deepPose()])
    for (let t = 520; t <= 700; t += 20) timeline.push([t, standingPose()])
    for (let t = 720; t <= 1000; t += 20) timeline.push([t, deepPose()])
    for (let t = 1020; t <= 1200; t += 20) timeline.push([t, standingPose()])
    for (const [t, pose] of timeline) {
      rec = {
        ...rec,
        frames: [...rec.frames, { t, poses: [packPose(pose)] }],
      }
    }
    const { reps } = repStats(rec)
    expect(reps.length).toBe(2)
    expect(reps[0]!.depthDeg).toBeLessThan(110)
    expect(reps[1]!.tempoMs).toBe(500)
  })
})
