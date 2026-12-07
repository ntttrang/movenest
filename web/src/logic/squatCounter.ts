import {
  hipDropInTorsos,
  poseMetrics,
  shoulderDropInTorsos,
  visible,
  LM,
} from '../engine/landmarks'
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
  downDepthTorsos: 0.28,
  upDepthTorsos: 0.1,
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
  baselineSamples: number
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
    baselineSamples: 0,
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
    baselineSamples: n,
  }
}

function depthFromPose(
  state: SquatCounterState,
  landmarks: LandmarkLike[],
  minVisibility: number,
): number | null {
  const anklesOk =
    visible(landmarks[LM.LEFT_ANKLE], minVisibility) ||
    visible(landmarks[LM.RIGHT_ANKLE], minVisibility)
  const hipsOk =
    visible(landmarks[LM.LEFT_HIP], minVisibility) &&
    visible(landmarks[LM.RIGHT_HIP], minVisibility)

  if (hipsOk && anklesOk && state.baselineHipY !== null) {
    const d = hipDropInTorsos(landmarks, state.baselineHipY, minVisibility)
    if (d !== null) return d
  }
  if (state.baselineShoulderY !== null) {
    return shoulderDropInTorsos(landmarks, state.baselineShoulderY, minVisibility)
  }
  return null
}

/**
 * Pure squat rep state machine with hysteresis + EMA smoothing.
 * Prefers torso-scaled hip (or shoulder) depth for front-facing webcams;
 * knee angle still contributes when visible.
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

  const depth = depthFromPose(next, landmarks, config.minVisibility)

  const deepByAngle = smoothed !== null && smoothed <= config.downThresholdDeg
  const standingByAngle = smoothed !== null && smoothed >= config.upThresholdDeg
  const deepByDepth = depth !== null && depth >= config.downDepthTorsos
  const standingByDepth = depth !== null && depth <= config.upDepthTorsos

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
      (hasDepth && depth !== null && depth > config.upDepthTorsos) ||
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
