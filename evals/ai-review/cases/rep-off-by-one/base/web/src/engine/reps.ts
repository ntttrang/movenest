/** Squat/lunge rep counter: a rep = go below `down`, then come back above `up`. */
export const REP_DOWN_DEG = 90
export const REP_UP_DEG = 160

/**
 * Count completed reps from a series of knee angles (degrees), one per pose frame.
 * Every frame is considered, including the last one.
 */
export function countReps(
  kneeAngles: readonly number[],
  down = REP_DOWN_DEG,
  up = REP_UP_DEG,
): number {
  let reps = 0
  let low = false
  for (let i = 0; i < kneeAngles.length; i++) {
    const angle = kneeAngles[i]!
    if (!low && angle <= down) {
      low = true
    } else if (low && angle >= up) {
      reps += 1
      low = false
    }
  }
  return reps
}
