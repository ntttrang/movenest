import type { LandmarkLike } from '../logic/angles'
import { LM, visible } from '../engine/landmarks'

export interface Vec2 {
  x: number
  y: number
}

export interface CircleCollider {
  center: Vec2
  radius: number
}

export interface HeadColliderConfig {
  minVisibility?: number
  /** Nose shift toward mid-ear, in L (default 0.1). */
  noseShift?: number
  /** Minimum radius in L (default 0.28). */
  minRadiusL?: number
}

/**
 * Head collider: nose shifted 0.1 L toward mid-ear;
 * r = max(0.5 · ‖earL − earR‖, 0.28 L).
 */
export function headCollider(
  pose: LandmarkLike[],
  L: number,
  config: HeadColliderConfig = {},
): CircleCollider | null {
  const minVis = config.minVisibility ?? 0.5
  const nose = pose[LM.NOSE]
  const earL = pose[7] // LEFT_EAR
  const earR = pose[8] // RIGHT_EAR
  if (!visible(nose, minVis)) return null

  const shift = config.noseShift ?? 0.1
  const minRadiusL = config.minRadiusL ?? 0.28

  let center: Vec2 = { x: nose.x, y: nose.y }
  if (visible(earL, minVis) && visible(earR, minVis) && L > 1e-6) {
    const midEar = { x: (earL.x + earR.x) / 2, y: (earL.y + earR.y) / 2 }
    const dx = midEar.x - nose.x
    const dy = midEar.y - nose.y
    const dist = Math.hypot(dx, dy)
    if (dist > 1e-6) {
      const t = (shift * L) / dist
      center = { x: nose.x + dx * t, y: nose.y + dy * t }
    }
  }

  let radius = minRadiusL * Math.max(L, 0)
  if (visible(earL, minVis) && visible(earR, minVis)) {
    const earSpan = Math.hypot(earL.x - earR.x, earL.y - earR.y)
    radius = Math.max(0.5 * earSpan, radius)
  }

  return { center, radius }
}

/**
 * Hand point: wrist + 0.35 · (index − wrist).
 */
export function handPoint(
  wrist: LandmarkLike | undefined,
  index: LandmarkLike | undefined,
  minVisibility = 0.5,
): Vec2 | null {
  if (!visible(wrist, minVisibility)) return null
  if (!visible(index, minVisibility)) {
    return { x: wrist.x, y: wrist.y }
  }
  return {
    x: wrist.x + 0.35 * (index.x - wrist.x),
    y: wrist.y + 0.35 * (index.y - wrist.y),
  }
}

export function leftHandPoint(
  pose: LandmarkLike[],
  minVisibility = 0.5,
): Vec2 | null {
  return handPoint(pose[LM.LEFT_WRIST], pose[19], minVisibility) // LEFT_INDEX
}

export function rightHandPoint(
  pose: LandmarkLike[],
  minVisibility = 0.5,
): Vec2 | null {
  return handPoint(pose[LM.RIGHT_WRIST], pose[20], minVisibility) // RIGHT_INDEX
}

/**
 * Reach hit: ‖hand − t‖ ≤ r_t + 0.18 L
 */
export function reachHit(
  hand: Vec2,
  target: Vec2,
  targetRadius: number,
  L: number,
  reachPad = 0.18,
): boolean {
  const lim = targetRadius + reachPad * Math.max(L, 0)
  return Math.hypot(hand.x - target.x, hand.y - target.y) <= lim
}

export function circlesOverlap(a: CircleCollider, b: CircleCollider): boolean {
  return (
    Math.hypot(a.center.x - b.center.x, a.center.y - b.center.y) <=
    a.radius + b.radius
  )
}
