import type { LandmarkLike } from '../logic/angles'
import { LM, poseMetrics, visible } from '../engine/landmarks'
import type { DuckJumpMove } from '../engine/types'

export const DUCK_TORSO_THRESHOLD = 0.35
export const JUMP_TORSO_THRESHOLD = 0.15
export const JUMP_ANKLE_THRESHOLD = 0.1
export const DUCK_JUMP_REFRACTORY_MS = 300

export interface DuckJumpConfig {
  duckTorsos?: number
  jumpTorsos?: number
  ankleTorsos?: number
  refractoryMs?: number
  minVisibility?: number
}

export interface DuckJumpState {
  /** Last level reading before edge filtering. */
  prevLevel: DuckJumpMove
  refractoryUntilMs: number
}

export interface DuckJumpOutput {
  /** Edge-triggered move (null during refractory / no edge). */
  move: DuckJumpMove
  /** Continuous level detection. */
  level: DuckJumpMove
  duckSignal: number
  jumpSignal: number
}

export function createDuckJumpState(): DuckJumpState {
  return { prevLevel: null, refractoryUntilMs: 0 }
}

export function duckSignal(noseY: number, noseY0: number, L0: number): number {
  if (!(L0 > 1e-6)) return 0
  return (noseY - noseY0) / L0
}

export function jumpSignal(hipY: number, hipY0: number, L0: number): number {
  if (!(L0 > 1e-6)) return 0
  return (hipY0 - hipY) / L0
}

/**
 * Level detection: duck / jump from nose & hip vs baselines, scaled by L0.
 * Jump also fires when both ankles rise > 0.10 L0.
 */
export function detectDuckJump(
  pose: LandmarkLike[],
  baselineNoseY: number,
  baselineHipY: number,
  opts?: DuckJumpConfig & { L0?: number; baselineAnkleY?: number | null },
): DuckJumpMove {
  const minVisibility = opts?.minVisibility ?? 0.4
  const nose = pose[LM.NOSE]
  if (!visible(nose, minVisibility)) return null
  const m = poseMetrics(pose, minVisibility)
  if (!m.midHip) return null

  const L0 = opts?.L0 ?? m.torsoLength
  if (L0 === null || !(L0 > 1e-6)) {
    // Fixed-offset fallback (Phase 1 compat).
    if (nose.y > baselineNoseY + 0.08) return 'duck'
    if (m.midHip.y < baselineHipY - 0.06) return 'jump'
    return null
  }

  const duckT = opts?.duckTorsos ?? DUCK_TORSO_THRESHOLD
  const jumpT = opts?.jumpTorsos ?? JUMP_TORSO_THRESHOLD
  const ankleT = opts?.ankleTorsos ?? JUMP_ANKLE_THRESHOLD

  if (duckSignal(nose.y, baselineNoseY, L0) > duckT) return 'duck'
  if (jumpSignal(m.midHip.y, baselineHipY, L0) > jumpT) return 'jump'

  const baselineAnkleY = opts?.baselineAnkleY
  if (baselineAnkleY != null) {
    const la = pose[LM.LEFT_ANKLE]
    const ra = pose[LM.RIGHT_ANKLE]
    if (visible(la, minVisibility) && visible(ra, minVisibility)) {
      const ankleY = (la.y + ra.y) / 2
      if ((baselineAnkleY - ankleY) / L0 > ankleT) return 'jump'
    }
  }
  return null
}

/**
 * Edge-triggered duck/jump with 300 ms refractory after a fire.
 */
export function updateDuckJump(
  state: DuckJumpState,
  pose: LandmarkLike[] | null,
  baselineNoseY: number,
  baselineHipY: number,
  nowMs: number,
  opts?: DuckJumpConfig & { L0?: number; baselineAnkleY?: number | null },
): { state: DuckJumpState; output: DuckJumpOutput } {
  const level =
    pose === null
      ? null
      : detectDuckJump(pose, baselineNoseY, baselineHipY, opts)

  let duckSig = 0
  let jumpSig = 0
  if (pose) {
    const nose = pose[LM.NOSE]
    const m = poseMetrics(pose, opts?.minVisibility ?? 0.4)
    const L0 = opts?.L0 ?? m.torsoLength ?? 0
    if (nose && m.midHip) {
      duckSig = duckSignal(nose.y, baselineNoseY, L0)
      jumpSig = jumpSignal(m.midHip.y, baselineHipY, L0)
    }
  }

  let move: DuckJumpMove = null
  let refractoryUntilMs = state.refractoryUntilMs
  const refractoryMs = opts?.refractoryMs ?? DUCK_JUMP_REFRACTORY_MS

  if (nowMs >= refractoryUntilMs && level && level !== state.prevLevel) {
    move = level
    refractoryUntilMs = nowMs + refractoryMs
  }

  return {
    state: { prevLevel: level, refractoryUntilMs },
    output: { move, level, duckSignal: duckSig, jumpSignal: jumpSig },
  }
}

export type { DuckJumpMove }
