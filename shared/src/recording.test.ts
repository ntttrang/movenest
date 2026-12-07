import { gzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { analyzeMovement } from './movementAnalyzers.js'
import { repStats } from './movement.js'
import {
  appendRecordingFrame,
  appendSlotFrame,
  createEmptyRecording,
  createSlotRecording,
  decodeRecording,
  encodeRecording,
  estimateUncompressedBytes,
  expandSlotPose,
  MAX_RECORDING_BYTES,
  MAX_RECORDING_BYTES_PER_MINUTE,
  packPose,
  perSlotRecordings,
  shouldUploadRecording,
  unpackPose,
} from './recording.js'
import { squatBottomPose, standingPose as skeletonStanding } from './testing/skeleton.js'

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

describe('slot recordings', () => {
  it('keeps only player 2 in that slot', () => {
    let rec = createEmptyRecording()
    const pia = standingPose()
    pia[11] = { x: 0.91, y: 0.2, visibility: 1 }
    rec = appendRecordingFrame(rec, 0, [standingPose(), pia])
    const slots = perSlotRecordings(rec, 'exercise:squat')
    expect(slots).toHaveLength(2)
    const expanded = expandSlotPose(slots[1]!, slots[1]!.frames[0]!.poses[0]!)
    expect(expanded[11]!.x).toBeCloseTo(0.91, 2)
    expect(expanded[11]!.x).not.toBeCloseTo(0.4, 2)
    expect(shouldUploadRecording('game:dumpling-catch', false)).toBe(false)
    expect(shouldUploadRecording('exercise:squat', false)).toBe(true)
  })

  it('stays under 200 kB per minute with core17', () => {
    let rec = createSlotRecording(0, 'exercise:squat', 'core17')
    const pose = standingPose()
    for (let i = 0; i < 600; i++) rec = appendSlotFrame(rec, i * 100, [pose])
    const gz = gzipSync(Buffer.from(JSON.stringify(rec)))
    expect(gz.byteLength).toBeLessThanOrEqual(MAX_RECORDING_BYTES_PER_MINUTE)
  })
})

describe('movement analyzers', () => {
  it('reports squat depth in L, jack cadence, lunge balance, and hold sway', () => {
    let squat = createSlotRecording(0, 'exercise:squat')
    squat = appendSlotFrame(squat, 0, [skeletonStanding()])
    squat = appendSlotFrame(squat, 400, [squatBottomPose()])
    squat = appendSlotFrame(squat, 800, [skeletonStanding()])
    const squatSummary = analyzeMovement(squat)
    expect(squatSummary.analyzer).toBe('squat')
    expect(squatSummary.depthL).toBeGreaterThan(0.2)
    expect(squatSummary.summary).toMatch(/Squat depth/)

    let jack = createSlotRecording(0, 'exercise:jumping-jack')
    const closed = skeletonStanding()
    const open = skeletonStanding()
    open[27] = { ...open[27]!, x: open[27]!.x - 0.2 }
    open[28] = { ...open[28]!, x: open[28]!.x + 0.2 }
    jack = appendSlotFrame(jack, 0, [closed])
    jack = appendSlotFrame(jack, 300, [open])
    jack = appendSlotFrame(jack, 600, [closed])
    expect(analyzeMovement(jack).cadencePerSec).toBeGreaterThan(0)

    let lunge = createSlotRecording(0, 'exercise:reverse-lunge')
    const left = skeletonStanding()
    left[25] = { ...left[25]!, y: left[25]!.y - 0.2 }
    lunge = appendSlotFrame(lunge, 0, [skeletonStanding()])
    lunge = appendSlotFrame(lunge, 200, [left])
    const balance = analyzeMovement(lunge)
    expect(balance.left).toBeGreaterThan(0)
    expect(balance.summary).toMatch(/left/)

    let hold = createSlotRecording(0, 'exercise:squat-hold')
    const sway = skeletonStanding()
    hold = appendSlotFrame(hold, 0, [skeletonStanding()])
    sway[23] = { ...sway[23]!, x: sway[23]!.x + 0.05 }
    sway[24] = { ...sway[24]!, x: sway[24]!.x + 0.05 }
    hold = appendSlotFrame(hold, 200, [sway])
    expect(analyzeMovement(hold).sway).toBeGreaterThan(0)
  })
})
