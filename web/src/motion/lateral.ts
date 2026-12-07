export const LATERAL_DEADZONE = 0.03
export const LATERAL_LANE_HYSTERESIS = 0.04
/** Denominator scale: aim = clamp((x_c − x_0) / (0.3 · aspect), −1, 1) */
export const LATERAL_SCALE = 0.3

export interface LateralConfig {
  deadzone?: number
  aspect?: number
  laneHysteresis?: number
}

export interface LateralState {
  /** Calibrated center x. */
  x0: number | null
  lane: -1 | 0 | 1
}

export interface LateralOutput {
  /** Clamped aim in [-1, 1] after deadzone. */
  aim: number
  raw: number
  lane: -1 | 0 | 1
}

export function createLateralState(x0: number | null = null): LateralState {
  return { x0, lane: 0 }
}

export function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n))
}

/**
 * Lateral aim from hip-center x (caller may pass shoulder-center as fallback).
 */
export function lateralAim(
  xCenter: number,
  x0: number,
  aspect = 16 / 9,
  deadzone = LATERAL_DEADZONE,
): { aim: number; raw: number } {
  const denom = LATERAL_SCALE * Math.max(aspect, 1e-6)
  const raw = clamp((xCenter - x0) / denom, -1, 1)
  const aim = Math.abs(raw) < deadzone ? 0 : raw
  return { aim, raw }
}

export function updateLateral(
  state: LateralState,
  xCenter: number | null,
  config: LateralConfig = {},
): { state: LateralState; output: LateralOutput } {
  const aspect = config.aspect ?? 16 / 9
  const deadzone = config.deadzone ?? LATERAL_DEADZONE
  const hyst = config.laneHysteresis ?? LATERAL_LANE_HYSTERESIS

  let x0 = state.x0
  if (xCenter === null) {
    return {
      state,
      output: { aim: 0, raw: 0, lane: state.lane },
    }
  }
  if (x0 === null) x0 = xCenter

  const { aim, raw } = lateralAim(xCenter, x0, aspect, deadzone)

  let lane = state.lane
  if (lane === 0) {
    if (aim >= hyst) lane = 1
    else if (aim <= -hyst) lane = -1
  } else if (lane === 1) {
    if (aim <= hyst - deadzone) lane = aim <= -hyst ? -1 : 0
  } else if (lane === -1) {
    if (aim >= -hyst + deadzone) lane = aim >= hyst ? 1 : 0
  }

  return {
    state: { x0, lane },
    output: { aim, raw, lane },
  }
}
