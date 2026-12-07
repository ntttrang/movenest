import { poseMetrics, visible, LM } from '../engine/landmarks'
import {
  hipDropSignal,
  HIP_DROP_THETA_DOWN,
  HIP_DROP_THETA_UP,
} from '../motion/hipDrop'
import {
  shoulderDropSignal,
  SHOULDER_DROP_THETA_DOWN,
  SHOULDER_DROP_THETA_UP,
  SHOULDER_SWITCH_IN_MS,
  SHOULDER_SWITCH_OUT_MS,
} from '../motion/shoulderDrop'
import { kneeAngleFromLandmarks, smoothAngle, type LandmarkLike } from './angles'

/** Cue shown to the player for coaching feedback. */
export type SquatCue = 'ready' | 'go_lower' | 'good_rep' | null

export type SquatPhase = 'standing' | 'down'

export interface SquatCounterConfig {
  /** Angle (deg) below which the squat is deep enough (enter down). */
  downThresholdDeg: number
  /** Angle (deg) above which the player has stood back up (complete rep). */
  upThresholdDeg: number
  /** EMA alpha for angle smoothing (higher = more responsive). */
  smoothingAlpha: number
  /** Minimum landmark visibility to trust a side. */
  minVisibility: number
  /** Hip/shoulder drop in torso lengths to count as down. */
  downDepthTorsos: number
  /** Drop at or below this (torsos) counts as standing again. */
  upDepthTorsos: number
}

export const DEFAULT_SQUAT_CONFIG: Readonly<SquatCounterConfig> = {
  downThresholdDeg: 100,
  upThresholdDeg: 155,
  smoothingAlpha: 0.35,
  minVisibility: 0.5,
  downDepthTorsos: HIP_DROP_THETA_DOWN,
  upDepthTorsos: HIP_DROP_THETA_UP,
}

export interface SquatCounterState {
  phase: SquatPhase
  reps: number
  smoothedAngle: number | null
  /** Positive = lower than standing baseline, in torso lengths. */
  depthTorsos: number | null
  cue: SquatCue
  lastRepAt: number | null
  baselineHipY: number | null
  baselineShoulderY: number | null
  /** Standing torso length L0 from calibration. */
  baselineL0: number | null
  baselineSamples: number
  /** Prefer shoulders after hips are unusable this long. */
  hipsUnusableSinceMs: number | null
  hipsUsableSinceMs: number | null
  usingShoulders: boolean
}

export function createSquatCounterState(): SquatCounterState {
  return {
    phase: 'standing',
    reps: 0,
    smoothedAngle: null,
    depthTorsos: null,
    cue: 'ready',
    lastRepAt: null,
    baselineHipY: null,
    baselineShoulderY: null,
    baselineL0: null,
    baselineSamples: 0,
    hipsUnusableSinceMs: null,
    hipsUsableSinceMs: null,
    usingShoulders: false,
  }
}

function calibrateStanding(
  state: SquatCounterState,
  landmarks: LandmarkLike[],
  minVisibility: number,
): SquatCounterState {
  const m = poseMetrics(landmarks, minVisibility)
  if (!m.midShoulder) return state
  const n = state.baselineSamples + 1
  const hipY = m.midHip?.y ?? state.baselineHipY
  const shoulderY = m.midShoulder.y
  const L = m.torsoLength
  return {
    ...state,
    baselineHipY:
      hipY === null || hipY === undefined
        ? state.baselineHipY
        : state.baselineHipY === null
          ? hipY
          : (state.baselineHipY * state.baselineSamples + hipY) / n,
    baselineShoulderY:
      state.baselineShoulderY === null
        ? shoulderY
        : (state.baselineShoulderY * state.baselineSamples + shoulderY) / n,
    baselineL0:
      L === null
        ? state.baselineL0
        : state.baselineL0 === null
          ? L
          : (state.baselineL0 * state.baselineSamples + L) / n,
    baselineSamples: n,
  }
}

function resolveShoulderFallback(
  state: SquatCounterState,
  hipsUsable: boolean,
  nowMs: number,
): Pick<
  SquatCounterState,
  'usingShoulders' | 'hipsUnusableSinceMs' | 'hipsUsableSinceMs'
> {
  let { usingShoulders, hipsUnusableSinceMs, hipsUsableSinceMs } = state
  if (hipsUsable) {
    hipsUnusableSinceMs = null
    if (hipsUsableSinceMs === null) hipsUsableSinceMs = nowMs
    if (usingShoulders && nowMs - hipsUsableSinceMs >= SHOULDER_SWITCH_OUT_MS) {
      usingShoulders = false
    }
  } else {
    hipsUsableSinceMs = null
    if (hipsUnusableSinceMs === null) hipsUnusableSinceMs = nowMs
    if (!usingShoulders && nowMs - hipsUnusableSinceMs >= SHOULDER_SWITCH_IN_MS) {
      usingShoulders = true
    }
  }
  return { usingShoulders, hipsUnusableSinceMs, hipsUsableSinceMs }
}

function depthFromPose(
  state: SquatCounterState,
  landmarks: LandmarkLike[],
  minVisibility: number,
  nowMs: number,
): { depth: number | null; fallback: ReturnType<typeof resolveShoulderFallback> } {
  const anklesOk =
    visible(landmarks[LM.LEFT_ANKLE], minVisibility) ||
    visible(landmarks[LM.RIGHT_ANKLE], minVisibility)
  const hipsOk =
    visible(landmarks[LM.LEFT_HIP], minVisibility) &&
    visible(landmarks[LM.RIGHT_HIP], minVisibility)
  const hipsUsable = hipsOk && anklesOk

  const fallback = resolveShoulderFallback(state, hipsUsable, nowMs)
  const L0 = state.baselineL0
  if (L0 === null || !(L0 > 1e-6)) {
    return { depth: null, fallback }
  }

  const m = poseMetrics(landmarks, minVisibility)

  if (!fallback.usingShoulders && hipsUsable && state.baselineHipY !== null && m.midHip) {
    return {
      depth: hipDropSignal(m.midHip.y, state.baselineHipY, L0),
      fallback,
    }
  }

  if (state.baselineShoulderY !== null && m.midShoulder) {
    // Shoulder fallback uses slightly tighter thresholds conceptually;
    // signal is still in L0 units for comparison against config depths.
    const s = shoulderDropSignal(m.midShoulder.y, state.baselineShoulderY, L0)
    return { depth: s, fallback }
  }

  return { depth: null, fallback }
}

/**
 * Pure squat rep state machine with hysteresis + EMA smoothing.
 * Prefers torso-scaled hipDrop / shoulderDrop from motion/ for front-facing
 * webcams; knee angle still contributes when visible (side-view cues).
 */
export function updateSquatCounter(
  state: SquatCounterState,
  landmarks: LandmarkLike[] | null,
  nowMs: number,
  config: SquatCounterConfig = DEFAULT_SQUAT_CONFIG,
): SquatCounterState {
  if (!landmarks || landmarks.length === 0) {
    return { ...state, cue: state.reps === 0 ? 'ready' : state.cue }
  }

  let next = state
  if (next.baselineSamples < 12 && next.phase === 'standing' && next.reps === 0) {
    next = calibrateStanding(next, landmarks, config.minVisibility)
  }

  const raw = kneeAngleFromLandmarks(landmarks, config.minVisibility)
  const smoothed =
    raw === null
      ? next.smoothedAngle
      : smoothAngle(next.smoothedAngle, raw, config.smoothingAlpha)

  const { depth, fallback } = depthFromPose(
    next,
    landmarks,
    config.minVisibility,
    nowMs,
  )
  next = { ...next, ...fallback }

  const downDepth = fallback.usingShoulders
    ? Math.min(config.downDepthTorsos, SHOULDER_DROP_THETA_DOWN)
    : config.downDepthTorsos
  const upDepth = fallback.usingShoulders
    ? Math.min(config.upDepthTorsos, SHOULDER_DROP_THETA_UP)
    : config.upDepthTorsos

  const deepByAngle = smoothed !== null && smoothed <= config.downThresholdDeg
  const standingByAngle = smoothed !== null && smoothed >= config.upThresholdDeg
  const deepByDepth = depth !== null && depth >= downDepth
  const standingByDepth = depth !== null && depth <= upDepth

  // Prefer depth when calibrated; otherwise fall back to knee angle alone.
  const hasDepth = next.baselineSamples >= 8 && depth !== null
  const isDeep = hasDepth ? deepByDepth || deepByAngle : deepByAngle
  const isStanding = hasDepth
    ? standingByDepth || (standingByAngle && !deepByDepth)
    : standingByAngle

  let { phase, reps, cue, lastRepAt } = next

  if (phase === 'standing') {
    if (isDeep) {
      phase = 'down'
      cue = null
    } else if (
      (hasDepth && depth !== null && depth > upDepth) ||
      (smoothed !== null &&
        smoothed < config.upThresholdDeg &&
        smoothed > config.downThresholdDeg)
    ) {
      cue = 'go_lower'
    } else {
      cue = 'ready'
    }
  } else if (phase === 'down') {
    if (isStanding) {
      phase = 'standing'
      reps += 1
      cue = 'good_rep'
      lastRepAt = nowMs
    } else {
      cue = null
    }
  }

  return {
    ...next,
    phase,
    reps,
    smoothedAngle: smoothed,
    depthTorsos: depth,
    cue,
    lastRepAt,
  }
}

/** Reset counters while keeping config external. */
export function resetSquatCounter(): SquatCounterState {
  return createSquatCounterState()
}
