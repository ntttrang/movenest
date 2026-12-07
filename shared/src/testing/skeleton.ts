import { LANDMARK_COUNT, type LandmarkPoint } from '../recording.js'

/** MediaPipe Pose landmark indices used by synthetic fixtures. */
export const SkeletonLM = {
  NOSE: 0,
  LEFT_EYE_INNER: 1,
  LEFT_EYE: 2,
  LEFT_EYE_OUTER: 3,
  RIGHT_EYE_INNER: 4,
  RIGHT_EYE: 5,
  RIGHT_EYE_OUTER: 6,
  LEFT_EAR: 7,
  RIGHT_EAR: 8,
  MOUTH_LEFT: 9,
  MOUTH_RIGHT: 10,
  LEFT_SHOULDER: 11,
  RIGHT_SHOULDER: 12,
  LEFT_ELBOW: 13,
  RIGHT_ELBOW: 14,
  LEFT_WRIST: 15,
  RIGHT_WRIST: 16,
  LEFT_PINKY: 17,
  RIGHT_PINKY: 18,
  LEFT_INDEX: 19,
  RIGHT_INDEX: 20,
  LEFT_THUMB: 21,
  RIGHT_THUMB: 22,
  LEFT_HIP: 23,
  RIGHT_HIP: 24,
  LEFT_KNEE: 25,
  RIGHT_KNEE: 26,
  LEFT_ANKLE: 27,
  RIGHT_ANKLE: 28,
  LEFT_HEEL: 29,
  RIGHT_HEEL: 30,
  LEFT_FOOT_INDEX: 31,
  RIGHT_FOOT_INDEX: 32,
} as const

export type VisibilityMask = {
  /** Default visibility for unset landmarks (0..1). */
  default?: number
  /** Per-index overrides. */
  byIndex?: Readonly<Record<number, number>>
  /** Named region overrides applied after byIndex. */
  hips?: number
  ankles?: number
  knees?: number
  shoulders?: number
  wrists?: number
  nose?: number
}

function lm(x: number, y: number, visibility = 1): LandmarkPoint {
  return { x, y, visibility }
}

/** Empty 33-landmark pose (optionally all visible). */
export function blankPose(visibility = 0): LandmarkPoint[] {
  return Array.from({ length: LANDMARK_COUNT }, () => lm(0, 0, visibility))
}

function setPair(
  pose: LandmarkPoint[],
  leftIdx: number,
  rightIdx: number,
  cx: number,
  y: number,
  halfWidth: number,
  visibility = 1,
): void {
  pose[leftIdx] = lm(cx - halfWidth, y, visibility)
  pose[rightIdx] = lm(cx + halfWidth, y, visibility)
}

/**
 * Apply visibility overrides. Named regions map to MediaPipe pairs.
 */
export function withVisibility(
  pose: readonly LandmarkPoint[],
  mask: VisibilityMask = {},
): LandmarkPoint[] {
  const def = mask.default
  const out = pose.map((p, i) => {
    const v =
      mask.byIndex?.[i] ??
      def ??
      p.visibility ??
      1
    return { x: p.x, y: p.y, visibility: v }
  })

  const apply = (indices: number[], v: number | undefined) => {
    if (v === undefined) return
    for (const i of indices) {
      const p = out[i]
      if (p) out[i] = { ...p, visibility: v }
    }
  }

  apply([SkeletonLM.NOSE], mask.nose)
  apply([SkeletonLM.LEFT_SHOULDER, SkeletonLM.RIGHT_SHOULDER], mask.shoulders)
  apply([SkeletonLM.LEFT_WRIST, SkeletonLM.RIGHT_WRIST], mask.wrists)
  apply([SkeletonLM.LEFT_HIP, SkeletonLM.RIGHT_HIP], mask.hips)
  apply([SkeletonLM.LEFT_KNEE, SkeletonLM.RIGHT_KNEE], mask.knees)
  apply([SkeletonLM.LEFT_ANKLE, SkeletonLM.RIGHT_ANKLE], mask.ankles)
  return out
}

export interface SkeletonOpts {
  /** Horizontal center of the body (0..1). */
  centerX?: number
  /** Standing mid-hip Y (y grows downward). */
  hipY?: number
  /** Torso length ≈ mid-shoulder to mid-hip. */
  torsoLength?: number
  /** Shoulder half-width. */
  shoulderHalf?: number
  /** Hip half-width. */
  hipHalf?: number
  visibility?: VisibilityMask
}

const DEFAULTS = {
  centerX: 0.5,
  hipY: 0.55,
  torsoLength: 0.25,
  shoulderHalf: 0.08,
  hipHalf: 0.05,
} as const

function baseStanding(opts: SkeletonOpts = {}): LandmarkPoint[] {
  const cx = opts.centerX ?? DEFAULTS.centerX
  const hipY = opts.hipY ?? DEFAULTS.hipY
  const L = opts.torsoLength ?? DEFAULTS.torsoLength
  const sh = opts.shoulderHalf ?? DEFAULTS.shoulderHalf
  const hh = opts.hipHalf ?? DEFAULTS.hipHalf
  const shoulderY = hipY - L
  // Unset landmarks stay at (0,0) with visibility 0 so drawers skip them
  // (blankPose(1) drew spokes from the canvas origin to wrists/shoulders).
  const pose = blankPose(0)

  pose[SkeletonLM.NOSE] = lm(cx, shoulderY - 0.1, 1)
  pose[SkeletonLM.LEFT_EYE_INNER] = lm(cx - 0.015, shoulderY - 0.11, 1)
  pose[SkeletonLM.LEFT_EYE] = lm(cx - 0.02, shoulderY - 0.11, 1)
  pose[SkeletonLM.LEFT_EYE_OUTER] = lm(cx - 0.03, shoulderY - 0.11, 1)
  pose[SkeletonLM.RIGHT_EYE_INNER] = lm(cx + 0.015, shoulderY - 0.11, 1)
  pose[SkeletonLM.RIGHT_EYE] = lm(cx + 0.02, shoulderY - 0.11, 1)
  pose[SkeletonLM.RIGHT_EYE_OUTER] = lm(cx + 0.03, shoulderY - 0.11, 1)
  pose[SkeletonLM.LEFT_EAR] = lm(cx - 0.04, shoulderY - 0.1, 1)
  pose[SkeletonLM.RIGHT_EAR] = lm(cx + 0.04, shoulderY - 0.1, 1)
  pose[SkeletonLM.MOUTH_LEFT] = lm(cx - 0.015, shoulderY - 0.06, 1)
  pose[SkeletonLM.MOUTH_RIGHT] = lm(cx + 0.015, shoulderY - 0.06, 1)
  setPair(pose, SkeletonLM.LEFT_SHOULDER, SkeletonLM.RIGHT_SHOULDER, cx, shoulderY, sh)
  setPair(pose, SkeletonLM.LEFT_ELBOW, SkeletonLM.RIGHT_ELBOW, cx, shoulderY + L * 0.45, sh + 0.02)
  setPair(pose, SkeletonLM.LEFT_WRIST, SkeletonLM.RIGHT_WRIST, cx, shoulderY + L * 0.9, sh + 0.03)
  setPair(pose, SkeletonLM.LEFT_PINKY, SkeletonLM.RIGHT_PINKY, cx, shoulderY + L * 0.96, sh + 0.05)
  setPair(pose, SkeletonLM.LEFT_INDEX, SkeletonLM.RIGHT_INDEX, cx, shoulderY + L * 0.95, sh + 0.04)
  setPair(pose, SkeletonLM.LEFT_THUMB, SkeletonLM.RIGHT_THUMB, cx, shoulderY + L * 0.92, sh + 0.02)
  setPair(pose, SkeletonLM.LEFT_HIP, SkeletonLM.RIGHT_HIP, cx, hipY, hh)
  setPair(pose, SkeletonLM.LEFT_KNEE, SkeletonLM.RIGHT_KNEE, cx, hipY + L * 0.7, hh)
  setPair(pose, SkeletonLM.LEFT_ANKLE, SkeletonLM.RIGHT_ANKLE, cx, hipY + L * 1.4, hh)
  setPair(pose, SkeletonLM.LEFT_HEEL, SkeletonLM.RIGHT_HEEL, cx, hipY + L * 1.42, hh)
  setPair(pose, SkeletonLM.LEFT_FOOT_INDEX, SkeletonLM.RIGHT_FOOT_INDEX, cx, hipY + L * 1.45, hh + 0.01)
  return pose
}

/** Neutral standing T-pose-ish front view. */
export function standingPose(opts: SkeletonOpts = {}): LandmarkPoint[] {
  return withVisibility(baseStanding(opts), opts.visibility)
}

/** Deep squat: hips dropped ~0.4 L, knees bent. */
export function squatBottomPose(opts: SkeletonOpts = {}): LandmarkPoint[] {
  const L = opts.torsoLength ?? DEFAULTS.torsoLength
  const hipY = (opts.hipY ?? DEFAULTS.hipY) + 0.4 * L
  const pose = baseStanding({ ...opts, hipY })
  const cx = opts.centerX ?? DEFAULTS.centerX
  const hh = opts.hipHalf ?? DEFAULTS.hipHalf
  // Knees forward/out a bit for a squat silhouette.
  setPair(pose, SkeletonLM.LEFT_KNEE, SkeletonLM.RIGHT_KNEE, cx, hipY + L * 0.35, hh + 0.03)
  setPair(pose, SkeletonLM.LEFT_ANKLE, SkeletonLM.RIGHT_ANKLE, cx, hipY + L * 0.85, hh)
  return withVisibility(pose, opts.visibility)
}

/** Arms raised above the head (jumping-jack open / arms-up). */
export function armsUpPose(opts: SkeletonOpts = {}): LandmarkPoint[] {
  const pose = baseStanding(opts)
  const cx = opts.centerX ?? DEFAULTS.centerX
  const hipY = opts.hipY ?? DEFAULTS.hipY
  const L = opts.torsoLength ?? DEFAULTS.torsoLength
  const shoulderY = hipY - L
  const sh = opts.shoulderHalf ?? DEFAULTS.shoulderHalf
  setPair(pose, SkeletonLM.LEFT_ELBOW, SkeletonLM.RIGHT_ELBOW, cx, shoulderY - L * 0.35, sh + 0.06)
  setPair(pose, SkeletonLM.LEFT_WRIST, SkeletonLM.RIGHT_WRIST, cx, shoulderY - L * 0.7, sh + 0.08)
  setPair(pose, SkeletonLM.LEFT_INDEX, SkeletonLM.RIGHT_INDEX, cx, shoulderY - L * 0.75, sh + 0.09)
  // Feet apart for jack-open silhouette (span > 1.6 · W0 for typical W0≈0.16).
  setPair(pose, SkeletonLM.LEFT_ANKLE, SkeletonLM.RIGHT_ANKLE, cx, hipY + L * 1.4, 0.15)
  return withVisibility(pose, opts.visibility)
}

/** Duck: nose dropped > 0.35 L from standing. */
export function duckPose(opts: SkeletonOpts = {}): LandmarkPoint[] {
  const pose = baseStanding(opts)
  const L = opts.torsoLength ?? DEFAULTS.torsoLength
  const nose = pose[SkeletonLM.NOSE]!
  pose[SkeletonLM.NOSE] = lm(nose.x, nose.y + 0.4 * L, nose.visibility ?? 1)
  const earL = pose[SkeletonLM.LEFT_EAR]!
  const earR = pose[SkeletonLM.RIGHT_EAR]!
  pose[SkeletonLM.LEFT_EAR] = lm(earL.x, earL.y + 0.4 * L, earL.visibility ?? 1)
  pose[SkeletonLM.RIGHT_EAR] = lm(earR.x, earR.y + 0.4 * L, earR.visibility ?? 1)
  return withVisibility(pose, opts.visibility)
}

/** Jump: hips (and ankles) risen > 0.15 L from standing. */
export function jumpPose(opts: SkeletonOpts = {}): LandmarkPoint[] {
  const L = opts.torsoLength ?? DEFAULTS.torsoLength
  const lift = 0.22 * L
  const hipY = (opts.hipY ?? DEFAULTS.hipY) - lift
  const pose = baseStanding({ ...opts, hipY })
  return withVisibility(pose, opts.visibility)
}

/** Mid-hip Y helper for fixtures. */
export function midHipY(pose: readonly LandmarkPoint[]): number | null {
  const l = pose[SkeletonLM.LEFT_HIP]
  const r = pose[SkeletonLM.RIGHT_HIP]
  if (!l || !r) return null
  return (l.y + r.y) / 2
}

/** Mid-shoulder Y helper for fixtures. */
export function midShoulderY(pose: readonly LandmarkPoint[]): number | null {
  const l = pose[SkeletonLM.LEFT_SHOULDER]
  const r = pose[SkeletonLM.RIGHT_SHOULDER]
  if (!l || !r) return null
  return (l.y + r.y) / 2
}
