import type { LandmarkLike } from '../logic/angles'

/**
 * Mirror MediaPipe landmarks into screen space (what players see on the
 * CSS-mirrored video). Call once per pose; logic and drawing share this space.
 */
export function mirrorLandmarksToScreen<T extends LandmarkLike>(
  pose: readonly T[],
): Array<T & { x: number; y: number }> {
  return pose.map((lm) => ({ ...lm, x: 1 - lm.x }))
}
