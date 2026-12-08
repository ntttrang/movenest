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
  | 'reverse-warrior'
  | 'triangle'
  | 'extended-side-angle'
  | 'crescent-lunge'
  | 'warrior3'
  | 'dancer'
  | 'eagle'
  | 'downward-dog'
  | 'plank'
  | 'cobra'
  | 'childs-pose'
  | 'cat'
  | 'cow'
  | 'low-lunge'
  | 'bridge'
  | 'butterfly'
  | 'seated-forward-fold'
  | 'seated-twist'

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

/** Seated shapes score from the arms so a cropped desk camera still matches. */
function seated(id: YogaPoseId, title: string, arm: Vec2, forearm: Vec2 = arm): YogaPoseDef {
  return {
    id,
    title,
    view: 'front',
    holdMs: 4_000,
    segments: [
      { seg: 'torso', dir: UP, required: false },
      seg('left-upper-arm', arm),
      seg('right-upper-arm', arm),
      seg('left-forearm', forearm),
      seg('right-forearm', forearm),
      { seg: 'left-thigh', dir: LEFT, required: false },
      { seg: 'right-thigh', dir: RIGHT, required: false },
      { seg: 'left-shin', dir: DOWN, required: false },
      { seg: 'right-shin', dir: DOWN, required: false },
    ],
  }
}

function named(
  id: YogaPoseId,
  title: string,
  view: 'front' | 'side',
  segments: SegmentTarget[],
): YogaPoseDef {
  return { id, title, view, holdMs: 4_000, segments }
}

const EASY = seated('easy-seat', 'Easy Seat', DOWN)
const BUTTERFLY = seated('butterfly', 'Butterfly', { x: -0.2, y: 1 }, { x: 0.2, y: 1 })
const SEATED_FOLD = seated('seated-forward-fold', 'Seated Forward Fold', { x: 0.2, y: 1 })
const SEATED_TWIST = seated('seated-twist', 'Seated Twist', LEFT, RIGHT)

const REVERSE_WARRIOR = named('reverse-warrior', 'Reverse Warrior', 'front', [
  seg('torso', { x: 0.35, y: -1 }),
  seg('left-upper-arm', DOWN),
  seg('right-upper-arm', UP),
  seg('left-forearm', DOWN),
  seg('right-forearm', UP),
  seg('left-thigh', { x: -0.35, y: 1 }),
  seg('left-shin', DOWN),
  seg('right-thigh', { x: 0.85, y: 0.55 }),
  seg('right-shin', DOWN),
])

const TRIANGLE = named('triangle', 'Triangle', 'front', limbs({ x: -1, y: 0.2 }, { x: -0.4, y: 1 }, DOWN))
const SIDE_ANGLE = named('extended-side-angle', 'Extended Side Angle', 'front', [
  seg('torso', { x: -0.8, y: 0.4 }),
  seg('left-upper-arm', DOWN),
  seg('right-upper-arm', UP),
  seg('left-forearm', DOWN),
  seg('right-forearm', UP),
  seg('left-thigh', { x: -0.3, y: 1 }),
  seg('left-shin', DOWN),
  seg('right-thigh', { x: 0.9, y: 0.4 }),
  seg('right-shin', DOWN),
])
const CRESCENT = named('crescent-lunge', 'Crescent Lunge', 'side', limbs(UP, { x: 0.15, y: 1 }, { x: 0.7, y: 0.6 }))
const WARRIOR3 = named('warrior3', 'Warrior III', 'side', limbs(UP, { x: 1, y: 0.05 }, { x: -1, y: 0.1 }))
const DANCER = named('dancer', 'Dancer', 'side', limbs(UP, DOWN, { x: 0.2, y: -1 }))
const EAGLE = named('eagle', 'Eagle', 'front', [
  seg('torso', UP),
  seg('left-upper-arm', RIGHT),
  seg('right-upper-arm', LEFT),
  seg('left-forearm', UP),
  seg('right-forearm', UP),
  seg('left-thigh', { x: 0.4, y: 1 }),
  seg('right-thigh', { x: -0.2, y: 1 }),
  seg('left-shin', DOWN),
  seg('right-shin', DOWN),
])
const DOG = named('downward-dog', 'Downward Dog', 'side', limbs({ x: 0.45, y: 1 }, { x: -0.35, y: 1 }, DOWN).map((s) =>
  s.seg === 'torso' ? seg('torso', { x: 1, y: -0.55 }) : s,
))
const PLANK = named('plank', 'Plank', 'side', limbs(DOWN, { x: 1, y: 0.05 }).map((s) =>
  s.seg === 'torso' ? seg('torso', { x: 1, y: 0 }) : s,
))
const COBRA = named('cobra', 'Cobra', 'side', limbs({ x: 0.2, y: 1 }, { x: 1, y: 0.2 }).map((s) =>
  s.seg === 'torso' ? seg('torso', { x: 0.85, y: -0.4 }) : s,
))
const CHILD = named('childs-pose', "Child's Pose", 'side', limbs({ x: 1, y: 0.15 }, { x: 0.1, y: 1 }).map((s) =>
  s.seg === 'torso' ? seg('torso', { x: 0.3, y: 1 }) : s,
))
const CAT = named('cat', 'Cat', 'side', limbs(DOWN, { x: 0.2, y: 1 }).map((s) =>
  s.seg === 'torso' ? seg('torso', { x: 0.15, y: -1 }) : s,
))
const COW = named('cow', 'Cow', 'side', limbs(DOWN, { x: 0.2, y: 1 }).map((s) =>
  s.seg === 'torso' ? seg('torso', { x: -0.15, y: -1 }) : s,
))
const LOW_LUNGE = named('low-lunge', 'Low Lunge', 'side', limbs(UP, { x: 0.15, y: 1 }, { x: 1, y: 0.15 }))
const BRIDGE = named('bridge', 'Bridge', 'side', limbs({ x: 0.4, y: 1 }, { x: 0.2, y: 1 }).map((s) =>
  s.seg === 'torso' ? seg('torso', { x: 1, y: -0.2 }) : s,
))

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
  'reverse-warrior': REVERSE_WARRIOR,
  triangle: TRIANGLE,
  'extended-side-angle': SIDE_ANGLE,
  'crescent-lunge': CRESCENT,
  warrior3: WARRIOR3,
  dancer: DANCER,
  eagle: EAGLE,
  'downward-dog': DOG,
  plank: PLANK,
  cobra: COBRA,
  'childs-pose': CHILD,
  cat: CAT,
  cow: COW,
  'low-lunge': LOW_LUNGE,
  bridge: BRIDGE,
  butterfly: BUTTERFLY,
  'seated-forward-fold': SEATED_FOLD,
  'seated-twist': SEATED_TWIST,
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

export const FLOW_POSES: Record<string, readonly YogaPoseId[]> = {
  'flow:sunrise-stretch': SUNRISE_POSES,
  'flow:little-tree': LITTLE_TREE_POSES,
  'flow:warrior-path': ['warrior1', 'warrior2', 'reverse-warrior', 'extended-side-angle', 'triangle', 'goddess'],
  'flow:balance-builders': ['tree', 'warrior3', 'dancer', 'eagle', 'mountain'],
  'flow:desk-unwind': ['easy-seat', 'seated-twist', 'butterfly'],
  'flow:floor-flow': ['cat', 'cow', 'downward-dog', 'plank', 'cobra', 'childs-pose', 'low-lunge'],
  'flow:hip-opener': ['low-lunge', 'crescent-lunge', 'seated-forward-fold', 'butterfly', 'bridge'],
}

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
