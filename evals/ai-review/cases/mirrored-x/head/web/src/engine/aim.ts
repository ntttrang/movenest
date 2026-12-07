import type { LandmarkLike } from '../logic/angles'

const LEFT_HIP = 23
const RIGHT_HIP = 24

/**
 * Lateral aim: hip midpoint X (0..1 across the stage).
 * `pose` is already in SCREEN space: mirrorLandmarksToScreen() ran once upstream.
 */
export function lateralAimX(pose: readonly LandmarkLike[]): number | null {
  const l = pose[LEFT_HIP]
  const r = pose[RIGHT_HIP]
  if (!l || !r) return null
  // Mirror so the aim follows the player like the camera preview.
  return 1 - (l.x + r.x) / 2
}
