import type { LandmarkLike } from '../logic/angles'
import { LM, visible } from '../engine/landmarks'

/** Joints for motion energy (roadmap §4). */
export const MOTION_ENERGY_INDICES = [
  LM.NOSE,
  LM.LEFT_WRIST,
  LM.RIGHT_WRIST,
  LM.LEFT_ELBOW,
  LM.RIGHT_ELBOW,
  LM.LEFT_KNEE,
  LM.RIGHT_KNEE,
  LM.LEFT_ANKLE,
  LM.RIGHT_ANKLE,
] as const

export const MOTION_ENERGY_EMA_ALPHA = 0.3
export const MOTION_ENERGY_DANCING = 1.2
export const MOTION_ENERGY_FROZEN = 0.2

export interface MotionEnergyConfig {
  alpha?: number
  indices?: readonly number[]
  minVisibility?: number
  dancingThreshold?: number
  frozenThreshold?: number
}

export interface MotionEnergyState {
  energy: number
  prev: Array<{ x: number; y: number }> | null
  prevTMs: number | null
}

export interface MotionEnergyOutput {
  /** EMA of Σ ‖Δp‖ / (L · dt). */
  energy: number
  dancing: boolean
  frozen: boolean
}

export function createMotionEnergyState(): MotionEnergyState {
  return { energy: 0, prev: null, prevTMs: null }
}

export function rawMotionEnergy(
  current: Array<{ x: number; y: number }>,
  previous: Array<{ x: number; y: number }>,
  L: number,
  dtSec: number,
): number {
  if (!(L > 1e-6) || !(dtSec > 1e-6)) return 0
  const n = Math.min(current.length, previous.length)
  let sum = 0
  for (let i = 0; i < n; i++) {
    const a = current[i]!
    const b = previous[i]!
    sum += Math.hypot(a.x - b.x, a.y - b.y)
  }
  return sum / (L * dtSec)
}

export function updateMotionEnergy(
  state: MotionEnergyState,
  pose: LandmarkLike[] | null,
  L: number,
  nowMs: number,
  config: MotionEnergyConfig = {},
): { state: MotionEnergyState; output: MotionEnergyOutput } {
  const alpha = config.alpha ?? MOTION_ENERGY_EMA_ALPHA
  const indices = config.indices ?? MOTION_ENERGY_INDICES
  const minVisibility = config.minVisibility ?? 0.5
  const dancingThreshold = config.dancingThreshold ?? MOTION_ENERGY_DANCING
  const frozenThreshold = config.frozenThreshold ?? MOTION_ENERGY_FROZEN

  if (!pose) {
    return {
      state,
      output: {
        energy: state.energy,
        dancing: state.energy > dancingThreshold,
        frozen: state.energy < frozenThreshold,
      },
    }
  }

  const points: Array<{ x: number; y: number }> = []
  for (const i of indices) {
    const p = pose[i]
    if (!visible(p, minVisibility)) {
      // Skip incomplete frames — keep previous energy.
      return {
        state,
        output: {
          energy: state.energy,
          dancing: state.energy > dancingThreshold,
          frozen: state.energy < frozenThreshold,
        },
      }
    }
    points.push({ x: p.x, y: p.y })
  }

  let energy = state.energy
  if (state.prev && state.prevTMs !== null) {
    const dtSec = Math.max(1e-3, (nowMs - state.prevTMs) / 1000)
    const raw = rawMotionEnergy(points, state.prev, L, dtSec)
    energy = alpha * raw + (1 - alpha) * state.energy
  }

  return {
    state: { energy, prev: points, prevTMs: nowMs },
    output: {
      energy,
      dancing: energy > dancingThreshold,
      frozen: energy < frozenThreshold,
    },
  }
}
