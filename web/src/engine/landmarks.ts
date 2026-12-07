import type { LandmarkLike } from '../logic/angles'
import type { FramingStatus, PoseMetrics } from './types'

export const LM = {
  NOSE: 0,
  LEFT_SHOULDER: 11,
  RIGHT_SHOULDER: 12,
  LEFT_ELBOW: 13,
  RIGHT_ELBOW: 14,
  LEFT_WRIST: 15,
  RIGHT_WRIST: 16,
  LEFT_HIP: 23,
  RIGHT_HIP: 24,
  LEFT_KNEE: 25,
  RIGHT_KNEE: 26,
  LEFT_ANKLE: 27,
  RIGHT_ANKLE: 28,
} as const

export function visible(
  lm: LandmarkLike | undefined,
  minVisibility = 0.4,
): lm is LandmarkLike {
  return !!lm && (lm.visibility ?? 1) >= minVisibility
}

function midPoint(
  a: LandmarkLike | undefined,
  b: LandmarkLike | undefined,
  minVisibility = 0.4,
): { x: number; y: number } | null {
  if (!visible(a, minVisibility) || !visible(b, minVisibility)) return null
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
}

/** Mid-shoulder, mid-hip, torso length \(L\), and torso center X. */
export function poseMetrics(
  pose: LandmarkLike[],
  minVisibility = 0.4,
): PoseMetrics {
  const midShoulder = midPoint(
    pose[LM.LEFT_SHOULDER],
    pose[LM.RIGHT_SHOULDER],
    minVisibility,
  )
  const midHip = midPoint(pose[LM.LEFT_HIP], pose[LM.RIGHT_HIP], minVisibility)
  let torsoLength: number | null = null
  if (midShoulder && midHip) {
    torsoLength = Math.hypot(midShoulder.x - midHip.x, midShoulder.y - midHip.y)
    if (torsoLength < 1e-4) torsoLength = null
  }
  const torsoCenterX =
    midShoulder && midHip
      ? (midShoulder.x + midHip.x) / 2
      : (midShoulder?.x ?? midHip?.x ?? null)
  return { midShoulder, midHip, torsoLength, torsoCenterX }
}

/**
 * Stable 2P identity: person on the viewer's left (smaller mirrored X after
 * CSS mirror ≈ larger raw landmark X) — we sort by raw torso-center X ascending
 * so index 0 is the left side of the *mirrored* stage (player standing on the
 * left from the family's view of the TV).
 *
 * CSS `scaleX(-1)` flips the stage: a person on the left of the screen has a
 * *larger* raw MediaPipe X. Sorting descending by X puts left-of-screen first.
 */
export function sortPosesLeftToRight<T extends LandmarkLike>(poses: T[][]): T[][] {
  return [...poses].sort((a, b) => {
    const ax = poseMetrics(a).torsoCenterX ?? 0.5
    const bx = poseMetrics(b).torsoCenterX ?? 0.5
    // Descending X → left side of mirrored stage first.
    return bx - ax
  })
}

export function checkFraming(
  pose: LandmarkLike[] | undefined,
  minVisibility = 0.45,
): FramingStatus {
  if (!pose) {
    return {
      ok: false,
      missing: ['shoulders', 'hips', 'knees', 'ankles'],
      message: 'Step into frame',
    }
  }
  const missing: FramingStatus['missing'] = []
  const hasShoulders =
    visible(pose[LM.LEFT_SHOULDER], minVisibility) &&
    visible(pose[LM.RIGHT_SHOULDER], minVisibility)
  const hasHips =
    visible(pose[LM.LEFT_HIP], minVisibility) &&
    visible(pose[LM.RIGHT_HIP], minVisibility)
  const hasKnees =
    visible(pose[LM.LEFT_KNEE], minVisibility) ||
    visible(pose[LM.RIGHT_KNEE], minVisibility)
  const hasAnkles =
    visible(pose[LM.LEFT_ANKLE], minVisibility) ||
    visible(pose[LM.RIGHT_ANKLE], minVisibility)
  if (!hasShoulders) missing.push('shoulders')
  if (!hasHips) missing.push('hips')
  if (!hasKnees) missing.push('knees')
  if (!hasAnkles) missing.push('ankles')

  // Squats/yoga need hips + knees; ankles preferred but shoulder fallback exists.
  const ok = hasShoulders && hasHips && hasKnees
  let message: string | null = null
  if (!ok) {
    message = 'Step back so shoulders, hips & knees are visible'
  } else if (!hasAnkles) {
    message = 'Ankles cropped — using shoulder depth fallback'
  }
  return { ok, missing, message }
}

/** Hip drop below a standing baseline, in torso lengths (positive = lower). */
export function hipDropInTorsos(
  pose: LandmarkLike[],
  baselineHipY: number,
  minVisibility = 0.4,
): number | null {
  const m = poseMetrics(pose, minVisibility)
  if (!m.midHip || m.torsoLength === null) return null
  return (m.midHip.y - baselineHipY) / m.torsoLength
}

/** Shoulder drop when hips/ankles are unreliable (positive = lower). */
export function shoulderDropInTorsos(
  pose: LandmarkLike[],
  baselineShoulderY: number,
  minVisibility = 0.4,
): number | null {
  const m = poseMetrics(pose, minVisibility)
  if (!m.midShoulder || m.torsoLength === null) return null
  return (m.midShoulder.y - baselineShoulderY) / m.torsoLength
}
