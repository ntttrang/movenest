import type { LandmarkLike } from '../logic/angles'
import { LM, visible } from '../engine/landmarks'

/** Wrist must clear the shoulder by this fraction of frame height. */
export const RAISE_HAND_CLEARANCE = 0.08

/**
 * True when either wrist is raised clearly above its shoulder
 * (screen space, y grows downward).
 */
export function isHandRaised(
  pose: LandmarkLike[] | undefined,
  minVisibility = 0.45,
  clearance = RAISE_HAND_CLEARANCE,
): boolean {
  if (!pose) return false
  const pairs: Array<[number, number]> = [
    [LM.LEFT_WRIST, LM.LEFT_SHOULDER],
    [LM.RIGHT_WRIST, LM.RIGHT_SHOULDER],
  ]
  for (const [wi, si] of pairs) {
    const w = pose[wi]
    const s = pose[si]
    if (!visible(w, minVisibility) || !visible(s, minVisibility)) continue
    if (w.y < s.y - clearance) return true
  }
  return false
}
