import type { Vec2 } from '../engine/types'
import { LM } from '../engine/landmarks'

/** Limb and torso segments compared as 2D directions (y grows downward). */
export type SegmentId =
  | 'torso'
  | 'left-upper-arm'
  | 'right-upper-arm'
  | 'left-forearm'
  | 'right-forearm'
  | 'left-thigh'
  | 'right-thigh'
  | 'left-shin'
  | 'right-shin'

export const SEGMENT_IDS: readonly SegmentId[] = [
  'torso',
  'left-upper-arm',
  'right-upper-arm',
  'left-forearm',
  'right-forearm',
  'left-thigh',
  'right-thigh',
  'left-shin',
  'right-shin',
]

/** Degrees of slack by coach difficulty. Beginner is the widest. */
export const SEGMENT_TAU_DEG = {
  beginner: 28,
  intermediate: 20,
  advanced: 14,
} as const

export interface SegmentTarget {
  seg: SegmentId
  /** Proximal → distal, screen space. Length is ignored. */
  dir: Vec2
  required?: boolean
}

export interface SegmentScore {
  seg: SegmentId
  angleDeg: number | null
  matched: boolean
}

export interface SegmentMatch {
  segments: SegmentScore[]
  /** Every required segment is within τ. */
  matched: boolean
  /** The winning comparison flipped left/right. */
  swapped: boolean
  /** The winning comparison mirrored target x. */
  flipped: boolean
}

type Point = { x: number; y: number; v?: number; visibility?: number }

const PAIRS: Record<Exclude<SegmentId, 'torso'>, [number, number]> = {
  'left-upper-arm': [LM.LEFT_SHOULDER, LM.LEFT_ELBOW],
  'right-upper-arm': [LM.RIGHT_SHOULDER, LM.RIGHT_ELBOW],
  'left-forearm': [LM.LEFT_ELBOW, LM.LEFT_WRIST],
  'right-forearm': [LM.RIGHT_ELBOW, LM.RIGHT_WRIST],
  'left-thigh': [LM.LEFT_HIP, LM.LEFT_KNEE],
  'right-thigh': [LM.RIGHT_HIP, LM.RIGHT_KNEE],
  'left-shin': [LM.LEFT_KNEE, LM.LEFT_ANKLE],
  'right-shin': [LM.RIGHT_KNEE, LM.RIGHT_ANKLE],
}

const SWAP: Partial<Record<SegmentId, SegmentId>> = {
  'left-upper-arm': 'right-upper-arm',
  'right-upper-arm': 'left-upper-arm',
  'left-forearm': 'right-forearm',
  'right-forearm': 'left-forearm',
  'left-thigh': 'right-thigh',
  'right-thigh': 'left-thigh',
  'left-shin': 'right-shin',
  'right-shin': 'left-shin',
}

export function unit(v: Vec2): Vec2 | null {
  const m = Math.hypot(v.x, v.y)
  if (m < 1e-6) return null
  return { x: v.x / m, y: v.y / m }
}

export function angleDeg(a: Vec2, b: Vec2): number {
  const dot = Math.max(-1, Math.min(1, a.x * b.x + a.y * b.y))
  return (Math.acos(dot) * 180) / Math.PI
}

function usable(p: Point | undefined): p is Point {
  if (!p) return false
  const vis = p.visibility ?? p.v ?? 1
  return vis >= 0.45
}

function mid(a: Point, b: Point): Vec2 {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
}

/** Direction of one segment on a pose, or null when a joint is missing. */
export function segmentDirection(pose: readonly Point[], seg: SegmentId): Vec2 | null {
  if (seg === 'torso') {
    const ls = pose[LM.LEFT_SHOULDER]
    const rs = pose[LM.RIGHT_SHOULDER]
    const lh = pose[LM.LEFT_HIP]
    const rh = pose[LM.RIGHT_HIP]
    if (!usable(ls) || !usable(rs) || !usable(lh) || !usable(rh)) return null
    const hips = mid(lh, rh)
    const shoulders = mid(ls, rs)
    return unit({ x: shoulders.x - hips.x, y: shoulders.y - hips.y })
  }
  const [i, j] = PAIRS[seg]
  const a = pose[i]
  const b = pose[j]
  if (!usable(a) || !usable(b)) return null
  return unit({ x: b.x - a.x, y: b.y - a.y })
}

function evaluate(
  pose: readonly Point[],
  targets: readonly SegmentTarget[],
  tauDeg: number,
  swap: boolean,
  flipX: boolean,
): SegmentScore[] {
  return targets.map((target) => {
    const observedId = swap ? (SWAP[target.seg] ?? target.seg) : target.seg
    const observed = segmentDirection(pose, observedId)
    const wanted = unit(target.dir)
    const dir = wanted && flipX ? { x: -wanted.x, y: wanted.y } : wanted
    if (!observed || !dir) {
      return { seg: target.seg, angleDeg: null, matched: false }
    }
    const angle = angleDeg(observed, dir)
    const required = target.required !== false
    return { seg: target.seg, angleDeg: angle, matched: !required || angle <= tauDeg }
  })
}

function rank(scores: SegmentScore[]): number {
  const matched = scores.filter((s) => s.matched).length
  const angles = scores.map((s) => s.angleDeg ?? 180)
  const mean = angles.reduce((a, b) => a + b, 0) / Math.max(1, angles.length)
  return matched * 1000 - mean
}

/**
 * Best of the four mirror modes: as written, x-flipped (facing the other way),
 * left/right swapped (other leg up), and both.
 */
export function matchSegments(
  pose: readonly Point[],
  targets: readonly SegmentTarget[],
  tauDeg: number,
): SegmentMatch {
  const modes = [
    { swap: false, flipX: false },
    { swap: false, flipX: true },
    { swap: true, flipX: false },
    { swap: true, flipX: true },
  ]
  let best = evaluate(pose, targets, tauDeg, false, false)
  let bestRank = rank(best)
  let swapped = false
  let flipped = false
  for (const mode of modes.slice(1)) {
    const scores = evaluate(pose, targets, tauDeg, mode.swap, mode.flipX)
    const r = rank(scores)
    if (r > bestRank) {
      best = scores
      bestRank = r
      swapped = mode.swap
      flipped = mode.flipX
    }
  }
  const required = targets.filter((t) => t.required !== false)
  const matched = required.every((t) => best.find((s) => s.seg === t.seg)?.matched)
  return { segments: best, matched, swapped, flipped }
}
