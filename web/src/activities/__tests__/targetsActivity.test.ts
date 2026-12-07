import { describe, expect, it } from 'vitest'
import {
  targetsActivity,
  wristHitsTarget,
  type TargetsState,
} from '../targetsActivity'
import type { LandmarkLike } from '../../logic/angles'

function wristPose(x: number, y: number): LandmarkLike[] {
  const blank = (): LandmarkLike => ({ x: 0, y: 0, visibility: 0 })
  const pose = Array.from({ length: 33 }, blank)
  pose[15] = { x, y, visibility: 1 }
  pose[16] = { x: x + 0.02, y, visibility: 1 }
  return pose
}

describe('targetsActivity', () => {
  it('detects wrist inside a target disk', () => {
    expect(wristHitsTarget({ x: 0.3, y: 0.4 }, { x: 0.3, y: 0.4, r: 0.05 })).toBe(
      true,
    )
    expect(wristHitsTarget({ x: 0.5, y: 0.5 }, { x: 0.3, y: 0.4, r: 0.05 })).toBe(
      false,
    )
  })

  it('uses aspect-correct hit tests so vertical reach matches the drawn circle', () => {
    const target = { x: 0.5, y: 0.5, r: 0.055 }
    // Near the top of a pixel-space circle (dy ≈ r * aspect in normalized Y).
    const nearTop = { x: 0.5, y: 0.5 - 0.055 * (16 / 9) * 0.9 }
    expect(wristHitsTarget(nearTop, target, 16 / 9)).toBe(true)
    // Same point fails a naive isotropic (aspect=1) test that ignored 16:9.
    expect(wristHitsTarget(nearTop, target, 1)).toBe(false)
  })

  it('scores a hit when the wrist reaches a spawned target', () => {
    let state = targetsActivity.init(1, 0) as TargetsState
    state = {
      ...state,
      targets: [
        {
          x: 0.3,
          y: 0.4,
          r: 0.06,
          playerIndex: 0,
          bornAt: 0,
          ttlMs: 2000,
        },
      ],
      nextSpawnAt: 10_000,
    }
    state = targetsActivity.step(state, [wristPose(0.3, 0.4)], 100)
    expect(state.hits[0]).toBe(1)
    expect(state.points[0]).toBe(10)
    expect(state.targets).toHaveLength(0)
    const score = targetsActivity.result(state, 0)
    expect(score).toEqual({ kind: 'points', points: 10, hits: 1, misses: 0 })
  })

  it('completes after the round duration', () => {
    const state = targetsActivity.init(1, 1000)
    expect(targetsActivity.isComplete?.(state)).toBe(false)
    const done = targetsActivity.step(state, [], 1000 + 60_000)
    expect(targetsActivity.isComplete?.(done)).toBe(true)
  })
})
