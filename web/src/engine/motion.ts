import type { LandmarkLike } from '../logic/angles'
import { LM, poseMetrics, visible } from './landmarks'
import type { DuckJumpMove } from './types'

/**
 * Duck / jump from nose & hip vs calibrated baselines, scaled by torso length.
 * Falls back to fixed offsets when \(L\) is unavailable.
 */
export function detectDuckJump(
  pose: LandmarkLike[],
  baselineNoseY: number,
  baselineHipY: number,
  opts?: { duckTorsos?: number; jumpTorsos?: number },
): DuckJumpMove {
  const nose = pose[LM.NOSE]
  if (!visible(nose, 0.4)) return null
  const m = poseMetrics(pose)
  if (!m.midHip) return null

  const duckT = opts?.duckTorsos ?? 0.35
  const jumpT = opts?.jumpTorsos ?? 0.25
  const L = m.torsoLength

  const duckDelta = L !== null ? duckT * L : 0.08
  const jumpDelta = L !== null ? jumpT * L : 0.06

  if (nose.y > baselineNoseY + duckDelta) return 'duck'
  if (m.midHip.y < baselineHipY - jumpDelta) return 'jump'
  return null
}

/** Mean landmark travel since previous pose (normalized units). */
export function motionEnergy(
  current: LandmarkLike[],
  previous: LandmarkLike[] | null,
  indices: number[] = [
    LM.NOSE,
    LM.LEFT_WRIST,
    LM.RIGHT_WRIST,
    LM.LEFT_ANKLE,
    LM.RIGHT_ANKLE,
    LM.LEFT_HIP,
    LM.RIGHT_HIP,
  ],
): number {
  if (!previous) return 0
  let sum = 0
  let n = 0
  for (const i of indices) {
    const a = current[i]
    const b = previous[i]
    if (!visible(a, 0.35) || !visible(b, 0.35)) continue
    sum += Math.hypot(a.x - b.x, a.y - b.y)
    n += 1
  }
  return n === 0 ? 0 : sum / n
}

export function isStill(
  energy: number,
  threshold = 0.012,
): boolean {
  return energy <= threshold
}

/**
 * Jog-in-place: oscillation energy in ankles/knees over a short window.
 * `samples` are recent mid-ankle Y values (caller pushes each frame).
 */
export function jogCadence(samples: number[], minAmp = 0.02): number {
  if (samples.length < 6) return 0
  let peaks = 0
  for (let i = 2; i < samples.length - 2; i++) {
    const y = samples[i]!
    if (
      y < samples[i - 1]! - minAmp * 0.25 &&
      y < samples[i + 1]! - minAmp * 0.25 &&
      samples[i - 2]! - y > minAmp &&
      samples[i + 2]! - y > minAmp
    ) {
      peaks += 1
    }
  }
  return peaks
}

/** Lateral aim: hip X mapped to 0..1 across the stage. */
export function lateralAimX(pose: LandmarkLike[]): number | null {
  const m = poseMetrics(pose)
  return m.torsoCenterX
}

/** Tiny deterministic PRNG (mulberry32) for seeded activity rounds. */
export function mulberry32(seed: number): () => number {
  let t = seed >>> 0
  return () => {
    t = (t + 0x6d2b79f5) >>> 0
    let r = Math.imul(t ^ (t >>> 15), 1 | t)
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r)
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296
  }
}
