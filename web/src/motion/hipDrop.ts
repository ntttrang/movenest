import {
  createHysteresisState,
  updateHysteresis,
  type HysteresisOutput,
  type HysteresisState,
} from './hysteresis'

/** Roadmap §4: squat down / up thresholds in torso lengths (L0). */
export const HIP_DROP_THETA_DOWN = 0.35
export const HIP_DROP_THETA_UP = 0.12
export const HIP_DROP_THETA_DOWN_BEGINNER = 0.25

export interface HipDropConfig {
  thetaDown?: number
  thetaUp?: number
  dwellMs?: number
  refractoryMs?: number
  /** Use beginner/kids θ_d = 0.25. */
  beginner?: boolean
}

export interface HipDropState {
  hysteresis: HysteresisState
  reps: number
}

export interface HipDropOutput {
  /** s = (hipY − hipY0) / L0 — positive = lower. */
  signal: number
  active: boolean
  entered: boolean
  exited: boolean
  /** Incremented when exiting down (completed rep: down then up). */
  reps: number
  repCompleted: boolean
}

export function createHipDropState(): HipDropState {
  return { hysteresis: createHysteresisState(), reps: 0 }
}

/** s_t = (hipY_t − hipY_0) / L0 */
export function hipDropSignal(hipY: number, hipY0: number, L0: number): number {
  if (!(L0 > 1e-6)) return 0
  return (hipY - hipY0) / L0
}

function thresholds(config: HipDropConfig = {}): { down: number; up: number } {
  const down =
    config.thetaDown ??
    (config.beginner ? HIP_DROP_THETA_DOWN_BEGINNER : HIP_DROP_THETA_DOWN)
  const up = config.thetaUp ?? HIP_DROP_THETA_UP
  return { down, up }
}

/**
 * Rep counter: enter down when s ≥ θ_d (with dwell), exit/rep when s ≤ θ_u.
 */
export function updateHipDrop(
  state: HipDropState,
  signal: number,
  nowMs: number,
  config: HipDropConfig = {},
): { state: HipDropState; output: HipDropOutput } {
  const { down, up } = thresholds(config)
  const { state: hyst, output } = updateHysteresis(state.hysteresis, signal, nowMs, {
    thetaEnter: down,
    thetaExit: up,
    dwellMs: config.dwellMs,
    refractoryMs: config.refractoryMs,
  })
  let reps = state.reps
  let repCompleted = false
  if (output.exited) {
    reps += 1
    repCompleted = true
  }
  return {
    state: { hysteresis: hyst, reps },
    output: {
      signal,
      active: output.active,
      entered: output.entered,
      exited: output.exited,
      reps,
      repCompleted,
    },
  }
}

export type { HysteresisOutput, HysteresisState }
