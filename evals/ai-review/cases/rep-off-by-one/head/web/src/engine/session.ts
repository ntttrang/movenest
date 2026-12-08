import { countReps } from './reps'

export interface SetResult {
  reps: number
  durationMs: number
}

/**
 * Called once when the player ends the set. The final pose frame is the
 * "standing tall" frame that completes the last rep, so it must be counted.
 */
export function finishSet(kneeAngles: number[], startedAt: number, now: number): SetResult {
  return { reps: countReps(kneeAngles), durationMs: now - startedAt }
}
