import type { LandmarkLike } from '../logic/angles'
import { LM } from './landmarks'
import type { Baseline, BodyFrame, Joint, RegionVisibility, Slot, Vec2 } from './types'

const VIS = 0.5

function usable(j: Joint | undefined): j is Joint {
  return !!j && j.v >= VIS
}

function mid(a: Joint | undefined, b: Joint | undefined): Vec2 | null {
  if (!usable(a) || !usable(b)) return null
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
}

/**
 * Mirror MediaPipe landmarks into screen space (what players see on the
 * CSS-mirrored video). Call once per pose; logic and drawing share this space.
 */
export function mirrorLandmarksToScreen<T extends LandmarkLike>(
  pose: readonly T[],
): Array<T & { x: number; y: number }> {
  return pose.map((lm) => ({ ...lm, x: 1 - lm.x }))
}

export function toJoints(
  pose: ReadonlyArray<{ x: number; y: number; visibility?: number }>,
): Joint[] {
  return pose.map((lm) => ({
    x: lm.x,
    y: lm.y,
    v: lm.visibility ?? 1,
  }))
}

export function buildBodyFrame(
  slot: Slot,
  joints: readonly Joint[],
  raw: readonly Joint[],
  baseline: Baseline | null,
  aspect = 16 / 9,
): BodyFrame {
  const ls = joints[LM.LEFT_SHOULDER]
  const rs = joints[LM.RIGHT_SHOULDER]
  const lh = joints[LM.LEFT_HIP]
  const rh = joints[LM.RIGHT_HIP]
  const shoulderCenter = mid(ls, rs) ?? { x: 0.5, y: 0.3 }
  const hipCenter = mid(lh, rh)

  let W = 0
  if (usable(ls) && usable(rs)) {
    W = Math.hypot(ls.x - rs.x, ls.y - rs.y) * aspect
  } else if (baseline) {
    W = baseline.W0
  }

  let L: number
  if (hipCenter && usable(ls) && usable(rs)) {
    L = Math.hypot(
      (shoulderCenter.x - hipCenter.x) * aspect,
      shoulderCenter.y - hipCenter.y,
    )
  } else if (baseline) {
    const k = baseline.W0 > 1e-6 ? baseline.L0 / baseline.W0 : 1.35
    L = W * k
  } else {
    L = Math.max(W * 1.35, 0.15)
  }

  const regions: RegionVisibility = {
    head: usable(joints[LM.NOSE]),
    arms:
      (usable(joints[LM.LEFT_WRIST]) || usable(joints[LM.RIGHT_WRIST])) &&
      (usable(ls) || usable(rs)),
    hips: !!hipCenter,
    knees: usable(joints[LM.LEFT_KNEE]) || usable(joints[LM.RIGHT_KNEE]),
    ankles: usable(joints[LM.LEFT_ANKLE]) || usable(joints[LM.RIGHT_ANKLE]),
  }

  return {
    slot,
    joints,
    raw,
    L,
    W,
    hipCenter,
    shoulderCenter,
    regions,
    baseline,
  }
}

/** Iso-unit distance (x scaled by aspect so circles are round). */
export function isoDist(
  a: Vec2,
  b: Vec2,
  aspect: number,
): number {
  return Math.hypot((a.x - b.x) * aspect, a.y - b.y)
}
