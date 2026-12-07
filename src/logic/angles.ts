/** 2D point used for joint angle math (normalized or pixel space). */
export interface Point2D {
  x: number
  y: number
}

/**
 * Interior angle at vertex `b` formed by points `a`-`b`-`c`, in degrees.
 * Returns NaN if either segment has zero length.
 */
export function angleDegrees(a: Point2D, b: Point2D, c: Point2D): number {
  const baX = a.x - b.x
  const baY = a.y - b.y
  const bcX = c.x - b.x
  const bcY = c.y - b.y

  const magBa = Math.hypot(baX, baY)
  const magBc = Math.hypot(bcX, bcY)
  if (magBa === 0 || magBc === 0) {
    return Number.NaN
  }

  const cos = Math.min(1, Math.max(-1, (baX * bcX + baY * bcY) / (magBa * magBc)))
  return (Math.acos(cos) * 180) / Math.PI
}

/**
 * Exponential moving average. Seed with the first sample when previous is null.
 */
export function smoothAngle(
  previous: number | null,
  sample: number,
  alpha: number,
): number {
  if (!Number.isFinite(sample)) {
    return previous ?? Number.NaN
  }
  if (previous === null || !Number.isFinite(previous)) {
    return sample
  }
  const a = Math.min(1, Math.max(0, alpha))
  return a * sample + (1 - a) * previous
}

/** MediaPipe Pose landmark indices used for squat knee angles. */
export const PoseLandmarkIndex = {
  LEFT_HIP: 23,
  RIGHT_HIP: 24,
  LEFT_KNEE: 25,
  RIGHT_KNEE: 26,
  LEFT_ANKLE: 27,
  RIGHT_ANKLE: 28,
} as const

export interface LandmarkLike {
  x: number
  y: number
  visibility?: number
}

/**
 * Average left/right knee angles (hip–knee–ankle).
 * Skips a side when visibility is below `minVisibility` or angle is invalid.
 */
export function kneeAngleFromLandmarks(
  landmarks: LandmarkLike[],
  minVisibility = 0.5,
): number | null {
  const sides: Array<[number, number, number]> = [
    [
      PoseLandmarkIndex.LEFT_HIP,
      PoseLandmarkIndex.LEFT_KNEE,
      PoseLandmarkIndex.LEFT_ANKLE,
    ],
    [
      PoseLandmarkIndex.RIGHT_HIP,
      PoseLandmarkIndex.RIGHT_KNEE,
      PoseLandmarkIndex.RIGHT_ANKLE,
    ],
  ]

  const angles: number[] = []
  for (const [hipIdx, kneeIdx, ankleIdx] of sides) {
    const hip = landmarks[hipIdx]
    const knee = landmarks[kneeIdx]
    const ankle = landmarks[ankleIdx]
    if (!hip || !knee || !ankle) continue
    if (
      (hip.visibility ?? 1) < minVisibility ||
      (knee.visibility ?? 1) < minVisibility ||
      (ankle.visibility ?? 1) < minVisibility
    ) {
      continue
    }
    const deg = angleDegrees(hip, knee, ankle)
    if (Number.isFinite(deg)) angles.push(deg)
  }

  if (angles.length === 0) return null
  return angles.reduce((sum, v) => sum + v, 0) / angles.length
}
