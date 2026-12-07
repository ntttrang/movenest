import {
  createHipDropState,
  hipDropSignal,
  updateHipDrop,
  type HipDropConfig,
  type HipDropOutput,
  type HipDropState,
} from './hipDrop'

/** Roadmap §4 shoulder-drop fallback thresholds. */
export const SHOULDER_DROP_THETA_DOWN = 0.3
export const SHOULDER_DROP_THETA_UP = 0.1
export const SHOULDER_SWITCH_IN_MS = 300
export const SHOULDER_SWITCH_OUT_MS = 500

export interface ShoulderDropConfig extends HipDropConfig {
  thetaDown?: number
  thetaUp?: number
  /** Hips unusable this long → switch to shoulders. */
  switchInMs?: number
  /** Hips usable this long → switch back. */
  switchOutMs?: number
}

export type DropSource = 'hip' | 'shoulder'

export interface ShoulderDropState {
  source: DropSource
  hipsUnusableSinceMs: number | null
  hipsUsableSinceMs: number | null
  hip: HipDropState
  shoulder: HipDropState
}

export interface ShoulderDropOutput extends HipDropOutput {
  source: DropSource
}

export function createShoulderDropState(): ShoulderDropState {
  return {
    source: 'hip',
    hipsUnusableSinceMs: null,
    hipsUsableSinceMs: null,
    hip: createHipDropState(),
    shoulder: createHipDropState(),
  }
}

/** s_t = (shoulderY_t − shoulderY_0) / L0 */
export function shoulderDropSignal(
  shoulderY: number,
  shoulderY0: number,
  L0: number,
): number {
  if (!(L0 > 1e-6)) return 0
  return (shoulderY - shoulderY0) / L0
}

function resolveSource(
  state: ShoulderDropState,
  hipsUsable: boolean,
  nowMs: number,
  config: ShoulderDropConfig,
): Pick<
  ShoulderDropState,
  'source' | 'hipsUnusableSinceMs' | 'hipsUsableSinceMs'
> {
  const switchIn = config.switchInMs ?? SHOULDER_SWITCH_IN_MS
  const switchOut = config.switchOutMs ?? SHOULDER_SWITCH_OUT_MS
  let { source, hipsUnusableSinceMs, hipsUsableSinceMs } = state

  if (hipsUsable) {
    hipsUnusableSinceMs = null
    if (hipsUsableSinceMs === null) hipsUsableSinceMs = nowMs
    if (source === 'shoulder' && nowMs - hipsUsableSinceMs >= switchOut) {
      source = 'hip'
    }
  } else {
    hipsUsableSinceMs = null
    if (hipsUnusableSinceMs === null) hipsUnusableSinceMs = nowMs
    if (source === 'hip' && nowMs - hipsUnusableSinceMs >= switchIn) {
      source = 'shoulder'
    }
  }

  return { source, hipsUnusableSinceMs, hipsUsableSinceMs }
}

export interface DropPoseSample {
  hipY: number | null
  hipY0: number | null
  shoulderY: number | null
  shoulderY0: number | null
  L0: number
  hipsUsable: boolean
}

/**
 * Prefer hips; after hips are unusable for 300 ms use shoulders
 * (θ_d = 0.30, θ_u = 0.10); switch back after 500 ms usable hips.
 */
export function updateShoulderDrop(
  state: ShoulderDropState,
  sample: DropPoseSample,
  nowMs: number,
  config: ShoulderDropConfig = {},
): { state: ShoulderDropState; output: ShoulderDropOutput } {
  const src = resolveSource(state, sample.hipsUsable, nowMs, config)
  const hipSignal =
    sample.hipY !== null && sample.hipY0 !== null
      ? hipDropSignal(sample.hipY, sample.hipY0, sample.L0)
      : 0
  const shoulderSignal =
    sample.shoulderY !== null && sample.shoulderY0 !== null
      ? shoulderDropSignal(sample.shoulderY, sample.shoulderY0, sample.L0)
      : 0

  const hipCfg: HipDropConfig = {
    thetaDown: config.thetaDown ?? undefined,
    thetaUp: config.thetaUp ?? undefined,
    dwellMs: config.dwellMs,
    refractoryMs: config.refractoryMs,
    beginner: config.beginner,
  }

  // Always advance both counters with their default thresholds so switching is seamless.
  const hipUpdate = updateHipDrop(state.hip, hipSignal, nowMs, {
    ...hipCfg,
    thetaDown: hipCfg.thetaDown,
    thetaUp: hipCfg.thetaUp,
  })
  const shoulderUpdate = updateHipDrop(state.shoulder, shoulderSignal, nowMs, {
    dwellMs: config.dwellMs,
    refractoryMs: config.refractoryMs,
    thetaDown: config.thetaDown ?? SHOULDER_DROP_THETA_DOWN,
    thetaUp: config.thetaUp ?? SHOULDER_DROP_THETA_UP,
  })

  const activeUpdate = src.source === 'hip' ? hipUpdate : shoulderUpdate
  return {
    state: {
      ...src,
      hip: hipUpdate.state,
      shoulder: shoulderUpdate.state,
    },
    output: {
      ...activeUpdate.output,
      source: src.source,
    },
  }
}
