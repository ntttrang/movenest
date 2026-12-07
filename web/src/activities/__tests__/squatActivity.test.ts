import { describe, expect, it } from 'vitest'
import { unpackPose, standingPose, squatBottomPose } from '@movenest/shared'
import { SQUAT_RULE_DEPTH_TORSOS, squatActivity } from '../squatActivity'
import { DEFAULT_SQUAT_CONFIG } from '../../logic/squatCounter'
import { SQUAT_LOOP_FIXTURE } from '../../engine/__fixtures__'
import type { LandmarkLike } from '../../logic/angles'

function runFrames(frames: LandmarkLike[][], stepMs = 33): number {
  let state = squatActivity.init(1, 0)
  frames.forEach((pose, i) => {
    state = squatActivity.step(state, [pose], i * stepMs)
  })
  return state.players[0]!.reps
}

describe('squatActivity', () => {
  it('draws the rule line at the depth the counter requires', () => {
    expect(SQUAT_RULE_DEPTH_TORSOS).toBe(DEFAULT_SQUAT_CONFIG.downDepthTorsos)
  })

  it('counts a rep when the hips reach the drawn rule line', () => {
    const stand = standingPose()
    const L = 0.25
    const atRule = squatBottomPose({ hipY: 0.55 + (SQUAT_RULE_DEPTH_TORSOS + 0.01) * L - 0.4 * L })
    const frames = [
      ...Array.from({ length: 14 }, () => stand),
      ...Array.from({ length: 8 }, () => atRule),
      ...Array.from({ length: 8 }, () => stand),
    ]
    expect(runFrames(frames as LandmarkLike[][])).toBe(1)
  })

  it('counts reps from the fixture loop when a round starts at the fixture start', () => {
    const frames = SQUAT_LOOP_FIXTURE.frames.map(
      (f) => unpackPose(f.poses[0]!, SQUAT_LOOP_FIXTURE.landmarkCount) as LandmarkLike[],
    )
    expect(runFrames(frames)).toBeGreaterThanOrEqual(3)
  })
})
