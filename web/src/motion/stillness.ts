import type { LandmarkLike } from '../logic/angles'
import { LM, visible } from '../engine/landmarks'

/** Joints used for stillness (roadmap §4). */
export const STILLNESS_INDICES = [
  LM.NOSE,
  LM.LEFT_SHOULDER,
  LM.RIGHT_SHOULDER,
  LM.LEFT_HIP,
  LM.RIGHT_HIP,
  LM.LEFT_WRIST,
  LM.RIGHT_WRIST,
] as const

export const STILLNESS_DELTA_MS = 250
export const STILLNESS_AVG_MS = 500
export const STILLNESS_THRESHOLD = 0.12
export const STILLNESS_THRESHOLD_BEGINNER = 0.18
export const STILLNESS_MOVING_THRESHOLD = 0.25

export interface StillnessConfig {
  deltaMs?: number
  avgWindowMs?: number
  stillThreshold?: number
  movingThreshold?: number
  beginner?: boolean
  minVisibility?: number
  indices?: readonly number[]
}

export interface StillnessSample {
  tMs: number
  /** Per-tracked-joint positions at t. */
  points: Array<{ x: number; y: number }>
}

export interface StillnessState {
  history: StillnessSample[]
  /** Latest mean speed in L/s over the avg window. */
  velocity: number
}

export interface StillnessOutput {
  /** Averaged speed in L/s. */
  velocity: number
  still: boolean
  moving: boolean
}

export function createStillnessState(): StillnessState {
  return { history: [], velocity: 0 }
}

function extractPoints(
  pose: LandmarkLike[],
  indices: readonly number[],
  minVisibility: number,
): Array<{ x: number; y: number }> | null {
  const points: Array<{ x: number; y: number }> = []
  for (const i of indices) {
    const p = pose[i]
    if (!visible(p, minVisibility)) return null
    points.push({ x: p.x, y: p.y })
  }
  return points
}

/**
 * Instantaneous mean landmark speed / L over Δ (250 ms):
 * v = mean_j ‖p_j(t) − p_j(t−Δ)‖ / (L · Δ_sec)
 */
export function landmarkSpeed(
  current: Array<{ x: number; y: number }>,
  previous: Array<{ x: number; y: number }>,
  L: number,
  deltaSec: number,
): number {
  if (!(L > 1e-6) || !(deltaSec > 1e-6) || current.length === 0) return 0
  const n = Math.min(current.length, previous.length)
  if (n === 0) return 0
  let sum = 0
  for (let i = 0; i < n; i++) {
    const a = current[i]!
    const b = previous[i]!
    sum += Math.hypot(a.x - b.x, a.y - b.y)
  }
  return sum / n / (L * deltaSec)
}

export function updateStillness(
  state: StillnessState,
  pose: LandmarkLike[] | null,
  L: number,
  nowMs: number,
  config: StillnessConfig = {},
): { state: StillnessState; output: StillnessOutput } {
  const deltaMs = config.deltaMs ?? STILLNESS_DELTA_MS
  const avgWindowMs = config.avgWindowMs ?? STILLNESS_AVG_MS
  const stillThreshold =
    config.stillThreshold ??
    (config.beginner ? STILLNESS_THRESHOLD_BEGINNER : STILLNESS_THRESHOLD)
  const movingThreshold = config.movingThreshold ?? STILLNESS_MOVING_THRESHOLD
  const minVisibility = config.minVisibility ?? 0.5
  const indices = config.indices ?? STILLNESS_INDICES

  let history = state.history.filter((s) => nowMs - s.tMs <= avgWindowMs + deltaMs)

  if (pose) {
    const points = extractPoints(pose, indices, minVisibility)
    if (points) {
      history = [...history, { tMs: nowMs, points }]
    }
  }

  // Speeds from samples separated by ~deltaMs, then average over avg window.
  const speeds: number[] = []
  for (let i = history.length - 1; i >= 0; i--) {
    const cur = history[i]!
    if (nowMs - cur.tMs > avgWindowMs) break
    // Find sample closest to cur.tMs - deltaMs
    let best: StillnessSample | null = null
    let bestErr = Infinity
    for (let j = i - 1; j >= 0; j--) {
      const prev = history[j]!
      const err = Math.abs(cur.tMs - prev.tMs - deltaMs)
      if (err < bestErr) {
        bestErr = err
        best = prev
      }
      if (cur.tMs - prev.tMs > deltaMs * 1.5) break
    }
    if (best && bestErr <= deltaMs * 0.5) {
      const dt = (cur.tMs - best.tMs) / 1000
      speeds.push(landmarkSpeed(cur.points, best.points, L, dt))
    }
  }

  const velocity =
    speeds.length === 0 ? state.velocity : speeds.reduce((a, b) => a + b, 0) / speeds.length

  return {
    state: { history, velocity },
    output: {
      velocity,
      still: velocity < stillThreshold,
      moving: velocity > movingThreshold,
    },
  }
}
