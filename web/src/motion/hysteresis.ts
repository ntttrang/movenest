/**
 * Generic enter/exit hysteresis with dwell + refractory.
 * Enter when `s ≥ θ_enter` for ≥ dwell ms; exit when `s ≤ θ_exit`;
 * refractory after exit suppresses re-entry.
 */

export interface HysteresisConfig {
  thetaEnter: number
  thetaExit: number
  /** Default 120 ms. */
  dwellMs?: number
  /** Default 250 ms after exit. */
  refractoryMs?: number
}

export const DEFAULT_HYSTERESIS_DWELL_MS = 120
export const DEFAULT_HYSTERESIS_REFRACTORY_MS = 250

export interface HysteresisState {
  active: boolean
  /** Timestamp when s first crossed θ_enter while inactive (and not refractory). */
  enterCandidateSinceMs: number | null
  /** Earliest time a new enter may begin after an exit. */
  refractoryUntilMs: number
}

export interface HysteresisOutput {
  active: boolean
  /** True on the frame active becomes true. */
  entered: boolean
  /** True on the frame active becomes false. */
  exited: boolean
}

export function createHysteresisState(): HysteresisState {
  return {
    active: false,
    enterCandidateSinceMs: null,
    refractoryUntilMs: 0,
  }
}

export function updateHysteresis(
  state: HysteresisState,
  s: number,
  nowMs: number,
  config: HysteresisConfig,
): { state: HysteresisState; output: HysteresisOutput } {
  const dwellMs = config.dwellMs ?? DEFAULT_HYSTERESIS_DWELL_MS
  const refractoryMs = config.refractoryMs ?? DEFAULT_HYSTERESIS_REFRACTORY_MS
  const { thetaEnter, thetaExit } = config

  let active = state.active
  let enterCandidateSinceMs = state.enterCandidateSinceMs
  let refractoryUntilMs = state.refractoryUntilMs
  let entered = false
  let exited = false

  if (active) {
    enterCandidateSinceMs = null
    if (s <= thetaExit) {
      active = false
      exited = true
      refractoryUntilMs = nowMs + refractoryMs
    }
  } else if (nowMs < refractoryUntilMs) {
    enterCandidateSinceMs = null
  } else if (s >= thetaEnter) {
    if (enterCandidateSinceMs === null) {
      enterCandidateSinceMs = nowMs
    }
    if (nowMs - enterCandidateSinceMs >= dwellMs) {
      active = true
      entered = true
      enterCandidateSinceMs = null
    }
  } else {
    enterCandidateSinceMs = null
  }

  return {
    state: { active, enterCandidateSinceMs, refractoryUntilMs },
    output: { active, entered, exited },
  }
}
