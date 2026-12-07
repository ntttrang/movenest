import {
  decodeRecording,
  unpackPose,
  type LandmarkPoint,
  type SkeletonRecording,
} from './recording.js'

/** Per-rep squat depth (min knee angle) and tempo (ms since previous stand-up). */
export interface RepStat {
  depthDeg: number
  tempoMs: number
}

export interface MovementAnalysis {
  reps: RepStat[]
}

const LEFT_HIP = 23
const RIGHT_HIP = 24
const LEFT_KNEE = 25
const RIGHT_KNEE = 26
const LEFT_ANKLE = 27
const RIGHT_ANKLE = 28

const DEFAULT_DOWN_DEG = 100
const DEFAULT_UP_DEG = 155
const MIN_VISIBILITY = 0.5
const SMOOTH_ALPHA = 0.35

function angleDegrees(
  a: LandmarkPoint,
  b: LandmarkPoint,
  c: LandmarkPoint,
): number {
  const baX = a.x - b.x
  const baY = a.y - b.y
  const bcX = c.x - b.x
  const bcY = c.y - b.y
  const magBa = Math.hypot(baX, baY)
  const magBc = Math.hypot(bcX, bcY)
  if (magBa === 0 || magBc === 0) return Number.NaN
  const cos = Math.min(1, Math.max(-1, (baX * bcX + baY * bcY) / (magBa * magBc)))
  return (Math.acos(cos) * 180) / Math.PI
}

function kneeAngle(landmarks: LandmarkPoint[]): number | null {
  const sides: Array<[number, number, number]> = [
    [LEFT_HIP, LEFT_KNEE, LEFT_ANKLE],
    [RIGHT_HIP, RIGHT_KNEE, RIGHT_ANKLE],
  ]
  const angles: number[] = []
  for (const [hipIdx, kneeIdx, ankleIdx] of sides) {
    const hip = landmarks[hipIdx]
    const knee = landmarks[kneeIdx]
    const ankle = landmarks[ankleIdx]
    if (!hip || !knee || !ankle) continue
    if (
      (hip.visibility ?? 1) < MIN_VISIBILITY ||
      (knee.visibility ?? 1) < MIN_VISIBILITY ||
      (ankle.visibility ?? 1) < MIN_VISIBILITY
    ) {
      continue
    }
    const deg = angleDegrees(hip, knee, ankle)
    if (Number.isFinite(deg)) angles.push(deg)
  }
  if (angles.length === 0) return null
  return angles.reduce((sum, v) => sum + v, 0) / angles.length
}

function smooth(previous: number | null, sample: number): number {
  if (previous === null || !Number.isFinite(previous)) return sample
  return SMOOTH_ALPHA * sample + (1 - SMOOTH_ALPHA) * previous
}

/**
 * Derive squat depth/tempo from a skeleton recording of one primary pose (index 0).
 * Depth is the minimum smoothed knee angle during the down phase; tempo is ms between reps.
 */
export function repStats(
  input: SkeletonRecording | string,
  opts: { downThresholdDeg?: number; upThresholdDeg?: number } = {},
): MovementAnalysis {
  const recording = typeof input === 'string' ? decodeRecording(input) : input
  const downThreshold = opts.downThresholdDeg ?? DEFAULT_DOWN_DEG
  const upThreshold = opts.upThresholdDeg ?? DEFAULT_UP_DEG

  let phase: 'standing' | 'down' = 'standing'
  let smoothed: number | null = null
  let minDepth = Number.POSITIVE_INFINITY
  let lastRepAt: number | null = null
  const reps: RepStat[] = []

  for (const frame of recording.frames) {
    const pose = frame.poses[0]
    if (!pose) continue
    const landmarks = unpackPose(pose, recording.landmarkCount)
    const raw = kneeAngle(landmarks)
    if (raw === null) continue
    smoothed = smooth(smoothed, raw)

    if (phase === 'standing') {
      if (smoothed <= downThreshold) {
        phase = 'down'
        minDepth = smoothed
      }
    } else {
      minDepth = Math.min(minDepth, smoothed)
      if (smoothed >= upThreshold) {
        const tempoMs = lastRepAt === null ? 0 : Math.max(0, frame.t - lastRepAt)
        reps.push({
          depthDeg: Math.round(minDepth * 10) / 10,
          tempoMs: Math.round(tempoMs),
        })
        lastRepAt = frame.t
        phase = 'standing'
        minDepth = Number.POSITIVE_INFINITY
      }
    }
  }

  return { reps }
}
