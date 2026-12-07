import type { SegmentId, SegmentTarget } from '../../motion/segmentMatch'
import { unit } from '../../motion/segmentMatch'
import type { Vec2 } from '../../engine/types'

export type YogaPoseId =
  | 'mountain'
  | 'tree'
  | 'chair'
  | 'warrior1'
  | 'warrior2'
  | 'goddess'
  | 'standing-side-bend'
  | 'standing-forward-fold'
  | 'half-lift'
  | 'easy-seat'

export interface YogaPoseDef {
  id: YogaPoseId
  title: string
  view: 'front' | 'side'
  holdMs: number
  segments: SegmentTarget[]
}

const DOWN: Vec2 = { x: 0, y: 1 }
const UP: Vec2 = { x: 0, y: -1 }
const LEFT: Vec2 = { x: -1, y: 0 }
const RIGHT: Vec2 = { x: 1, y: 0 }

function seg(id: SegmentId, dir: Vec2): SegmentTarget {
  return { seg: id, dir, required: true }
}

function limbs(arm: Vec2, thigh: Vec2, shin: Vec2 = DOWN): SegmentTarget[] {
  return [
    seg('torso', UP),
    seg('left-upper-arm', arm),
    seg('right-upper-arm', arm),
    seg('left-forearm', arm),
    seg('right-forearm', arm),
    seg('left-thigh', thigh),
    seg('right-thigh', thigh),
    seg('left-shin', shin),
    seg('right-shin', shin),
  ]
}

/** Standing, arms down, both legs straight. */
const MOUNTAIN: YogaPoseDef = {
  id: 'mountain',
  title: 'Mountain',
  view: 'front',
  holdMs: 4_000,
  segments: limbs(DOWN, DOWN),
}

const TREE: YogaPoseDef = {
  id: 'tree',
  title: 'Tree',
  view: 'front',
  holdMs: 4_000,
  segments: [
    seg('torso', UP),
    seg('left-upper-arm', UP),
    seg('right-upper-arm', UP),
    seg('left-forearm', UP),
    seg('right-forearm', UP),
    // Lifted leg (the other side is accepted by the mirror swap).
    seg('left-thigh', { x: 0.55, y: 0.25 }),
    seg('left-shin', { x: 0.15, y: -0.9 }),
    seg('right-thigh', DOWN),
    seg('right-shin', DOWN),
  ],
}

const CHAIR: YogaPoseDef = {
  id: 'chair',
  title: 'Chair',
  view: 'side',
  holdMs: 4_000,
  segments: limbs({ x: 0.15, y: -1 }, { x: 0.85, y: 0.7 }, DOWN),
}

const WARRIOR1: YogaPoseDef = {
  id: 'warrior1',
  title: 'Warrior I',
  view: 'side',
  holdMs: 4_000,
  segments: [
    seg('torso', UP),
    seg('left-upper-arm', UP),
    seg('right-upper-arm', UP),
    seg('left-forearm', UP),
    seg('right-forearm', UP),
    seg('left-thigh', { x: 0.2, y: 1 }),
    seg('left-shin', DOWN),
    seg('right-thigh', { x: 0.75, y: 0.55 }),
    seg('right-shin', DOWN),
  ],
}

const WARRIOR2: YogaPoseDef = {
  id: 'warrior2',
  title: 'Warrior II',
  view: 'front',
  holdMs: 4_000,
  segments: [
    seg('torso', UP),
    seg('left-upper-arm', LEFT),
    seg('right-upper-arm', RIGHT),
    seg('left-forearm', LEFT),
    seg('right-forearm', RIGHT),
    seg('left-thigh', { x: -0.35, y: 1 }),
    seg('left-shin', DOWN),
    seg('right-thigh', { x: 0.85, y: 0.55 }),
    seg('right-shin', DOWN),
  ],
}

const GODDESS: YogaPoseDef = {
  id: 'goddess',
  title: 'Goddess',
  view: 'front',
  holdMs: 4_000,
  segments: [
    seg('torso', UP),
    seg('left-upper-arm', { x: -1, y: 0.15 }),
    seg('right-upper-arm', { x: 1, y: 0.15 }),
    seg('left-forearm', UP),
    seg('right-forearm', UP),
    seg('left-thigh', { x: -0.7, y: 1 }),
    seg('right-thigh', { x: 0.7, y: 1 }),
    seg('left-shin', DOWN),
    seg('right-shin', DOWN),
  ],
}

const SIDE_BEND: YogaPoseDef = {
  id: 'standing-side-bend',
  title: 'Standing Side Bend',
  view: 'front',
  holdMs: 4_000,
  segments: limbs(UP, DOWN).map((s) =>
    s.seg === 'torso' ? seg('torso', { x: 0.45, y: -1 }) : s,
  ),
}

const FOLD: YogaPoseDef = {
  id: 'standing-forward-fold',
  title: 'Standing Forward Fold',
  view: 'side',
  holdMs: 4_000,
  segments: limbs(DOWN, DOWN).map((s) => (s.seg === 'torso' ? seg('torso', DOWN) : s)),
}

const HALF_LIFT: YogaPoseDef = {
  id: 'half-lift',
  title: 'Half Lift',
  view: 'side',
  holdMs: 4_000,
  segments: limbs(DOWN, DOWN).map((s) =>
    s.seg === 'torso' ? seg('torso', { x: 1, y: -0.15 }) : s,
  ),
}

const EASY: YogaPoseDef = {
  id: 'easy-seat',
  title: 'Easy Seat',
  view: 'front',
  holdMs: 4_000,
  segments: [
    seg('torso', UP),
    seg('left-upper-arm', DOWN),
    seg('right-upper-arm', DOWN),
    seg('left-forearm', DOWN),
    seg('right-forearm', DOWN),
    seg('left-thigh', LEFT),
    seg('right-thigh', RIGHT),
    seg('left-shin', { x: 0.2, y: 1 }),
    seg('right-shin', { x: -0.2, y: 1 }),
  ],
}

export const YOGA_LIBRARY: Record<YogaPoseId, YogaPoseDef> = {
  mountain: MOUNTAIN,
  tree: TREE,
  chair: CHAIR,
  warrior1: WARRIOR1,
  warrior2: WARRIOR2,
  goddess: GODDESS,
  'standing-side-bend': SIDE_BEND,
  'standing-forward-fold': FOLD,
  'half-lift': HALF_LIFT,
  'easy-seat': EASY,
}

export const SUNRISE_POSES: readonly YogaPoseId[] = [
  'mountain',
  'standing-side-bend',
  'standing-forward-fold',
  'half-lift',
  'chair',
]

export const LITTLE_TREE_POSES: readonly YogaPoseId[] = [
  'mountain',
  'tree',
  'goddess',
  'chair',
  'warrior2',
]

export interface BuiltPose {
  points: Array<{ x: number; y: number; visibility: number }>
}

/**
 * Place a 33-landmark body whose segment directions match the pose.
 * Used by golden tests and as the shape of the ghost.
 */
export function realizePose(def: YogaPoseDef, centerX = 0.5): BuiltPose['points'] {
  const points = Array.from({ length: 33 }, () => ({ x: 0, y: 0, visibility: 0 }))
  const dir = (id: SegmentId): Vec2 => {
    const found = def.segments.find((s) => s.seg === id)
    return unit(found?.dir ?? DOWN) ?? DOWN
  }
  const torso = dir('torso')
  const hipY = 0.55
  const midHip = { x: centerX, y: hipY }
  const midShoulder = { x: midHip.x + torso.x * 0.25, y: midHip.y + torso.y * 0.25 }
  const perp = { x: -torso.y, y: torso.x }
  const set = (i: number, p: Vec2) => {
    points[i] = { x: p.x, y: p.y, visibility: 1 }
  }
  set(11, { x: midShoulder.x - perp.x * 0.08, y: midShoulder.y - perp.y * 0.08 })
  set(12, { x: midShoulder.x + perp.x * 0.08, y: midShoulder.y + perp.y * 0.08 })
  set(23, { x: midHip.x - 0.05, y: midHip.y })
  set(24, { x: midHip.x + 0.05, y: midHip.y })
  set(0, { x: midShoulder.x + torso.x * 0.08, y: midShoulder.y + torso.y * 0.08 })
  const chain = (
    from: number,
    midI: number,
    end: number,
    first: SegmentId,
    second: SegmentId,
  ) => {
    const a = points[from]!
    const d1 = dir(first)
    const knee = { x: a.x + d1.x * 0.16, y: a.y + d1.y * 0.16 }
    const d2 = dir(second)
    set(midI, knee)
    set(end, { x: knee.x + d2.x * 0.16, y: knee.y + d2.y * 0.16 })
  }
  chain(11, 13, 15, 'left-upper-arm', 'left-forearm')
  chain(12, 14, 16, 'right-upper-arm', 'right-forearm')
  chain(23, 25, 27, 'left-thigh', 'left-shin')
  chain(24, 26, 28, 'right-thigh', 'right-shin')
  return points
}

type Pt = { x: number; y: number; visibility: number }

const SIDE_PAIRS: Array<[number, number]> = [
  [11, 12],
  [13, 14],
  [15, 16],
  [23, 24],
  [25, 26],
  [27, 28],
]

/** Other leg up: swap left/right joints, keep their direction vectors. */
export function swapSides(pose: readonly Pt[]): Pt[] {
  const out = pose.map((p) => ({ ...p }))
  for (const [a, b] of SIDE_PAIRS) {
    const tmp = out[a]!
    out[a] = out[b]!
    out[b] = tmp
  }
  return out
}

/** Facing the other way: reflect x, leave landmark indices alone. */
export function faceOtherWay(pose: readonly Pt[]): Pt[] {
  return pose.map((p) => ({ ...p, x: 1 - p.x }))
}
