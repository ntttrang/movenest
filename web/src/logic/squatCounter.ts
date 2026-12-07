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
}

export const DEFAULT_SQUAT_CONFIG: Readonly<SquatCounterConfig> = {
  downThresholdDeg: 100,
  upThresholdDeg: 155,
  smoothingAlpha: 0.35,
  minVisibility: 0.5,
}

export interface SquatCounterState {
  phase: SquatPhase
  reps: number
  smoothedAngle: number | null
  cue: SquatCue
  lastRepAt: number | null
}

export function createSquatCounterState(): SquatCounterState {
  return {
    phase: 'standing',
    reps: 0,
    smoothedAngle: null,
    cue: 'ready',
    lastRepAt: null,
  }
}

/**
 * Pure squat rep state machine with hysteresis + EMA smoothing.
 * - standing → down when smoothed knee angle drops below `downThresholdDeg`
 * - down → standing when angle rises above `upThresholdDeg` (counts one rep)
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

  const raw = kneeAngleFromLandmarks(landmarks, config.minVisibility)
  if (raw === null) {
    return { ...state }
  }

  const smoothed = smoothAngle(state.smoothedAngle, raw, config.smoothingAlpha)
  let { phase, reps, cue, lastRepAt } = state

  if (phase === 'standing') {
    if (smoothed < config.upThresholdDeg && smoothed > config.downThresholdDeg) {
      cue = 'go_lower'
    }
    if (smoothed <= config.downThresholdDeg) {
      phase = 'down'
      cue = null
    }
  } else if (phase === 'down') {
    if (smoothed <= config.downThresholdDeg) {
      cue = null
    } else if (smoothed < config.upThresholdDeg) {
      cue = null
    }
    if (smoothed >= config.upThresholdDeg) {
      phase = 'standing'
      reps += 1
      cue = 'good_rep'
      lastRepAt = nowMs
    }
  }

  return {
    phase,
    reps,
    smoothedAngle: smoothed,
    cue,
    lastRepAt,
  }
}

/** Reset counters while keeping config external. */
export function resetSquatCounter(): SquatCounterState {
  return createSquatCounterState()
}
