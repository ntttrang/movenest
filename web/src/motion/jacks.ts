import type { LandmarkLike } from '../logic/angles'
import { LM, visible } from '../engine/landmarks'

export type JackPose = 'open' | 'closed' | 'unknown'

export interface JacksConfig {
  minVisibility?: number
  openAnkleW0?: number
  closedAnkleW0?: number
}

export interface JacksState {
  pose: JackPose
  reps: number
  /** Saw open after closed (needed for closed→open→closed). */
  sawOpen: boolean
}

export interface JacksOutput {
  pose: JackPose
  reps: number
  repCompleted: boolean
}

export function createJacksState(): JacksState {
  return { pose: 'unknown', reps: 0, sawOpen: false }
}

export function classifyJack(
  pose: LandmarkLike[],
  W0: number,
  config: JacksConfig = {},
): JackPose {
  const minVis = config.minVisibility ?? 0.5
  const openMul = config.openAnkleW0 ?? 1.6
  const closedMul = config.closedAnkleW0 ?? 1.0

  const nose = pose[LM.NOSE]
  const wL = pose[LM.LEFT_WRIST]
  const wR = pose[LM.RIGHT_WRIST]
  const sL = pose[LM.LEFT_SHOULDER]
  const sR = pose[LM.RIGHT_SHOULDER]
  const aL = pose[LM.LEFT_ANKLE]
  const aR = pose[LM.RIGHT_ANKLE]

  const wristsOk = visible(wL, minVis) && visible(wR, minVis)
  const anklesOk = visible(aL, minVis) && visible(aR, minVis)
  if (!wristsOk || !anklesOk || !visible(nose, minVis)) return 'unknown'

  const ankleSpan = Math.hypot(aL.x - aR.x, aL.y - aR.y)
  const wristsAboveNose = wL.y < nose.y && wR.y < nose.y
  const shouldersOk = visible(sL, minVis) && visible(sR, minVis)
  const wristsBelowShoulders =
    shouldersOk && wL.y > sL.y && wR.y > sR.y

  if (wristsAboveNose && ankleSpan > openMul * W0) return 'open'
  if (wristsBelowShoulders && ankleSpan < closedMul * W0) return 'closed'
  return 'unknown'
}

/**
 * Jumping jack state machine: a rep = closed → open → closed.
 */
export function updateJacks(
  state: JacksState,
  pose: LandmarkLike[] | null,
  W0: number,
  config: JacksConfig = {},
): { state: JacksState; output: JacksOutput } {
  if (!pose || !(W0 > 1e-6)) {
    return {
      state,
      output: { pose: state.pose, reps: state.reps, repCompleted: false },
    }
  }

  const classified = classifyJack(pose, W0, config)
  let { pose: cur, reps, sawOpen } = state
  let repCompleted = false

  if (classified === 'open') {
    if (cur === 'closed' || sawOpen || cur === 'unknown') {
      sawOpen = cur === 'closed' || sawOpen
    }
    if (cur === 'closed') sawOpen = true
    cur = 'open'
  } else if (classified === 'closed') {
    if (cur === 'open' && sawOpen) {
      reps += 1
      repCompleted = true
      sawOpen = false
    }
    cur = 'closed'
  }

  return {
    state: { pose: cur, reps, sawOpen },
    output: { pose: cur, reps, repCompleted },
  }
}
