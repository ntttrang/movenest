import { mirrorLandmarksToScreen } from './body'
import { lateralAimX } from './aim'
import type { LandmarkLike } from '../logic/angles'

/** Returns where the player is aiming, 0 (left of screen) .. 1 (right of screen). */
export function aimForFrame(rawPose: readonly LandmarkLike[]): number | null {
  const screenPose = mirrorLandmarksToScreen(rawPose)
  return lateralAimX(screenPose)
}
