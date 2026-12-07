import { describe, expect, it } from 'vitest'
import { LANDMARK_COUNT } from '../recording.js'
import {
  armsUpPose,
  blankPose,
  duckPose,
  jumpPose,
  midHipY,
  midShoulderY,
  squatBottomPose,
  standingPose,
  withVisibility,
} from './skeleton.js'

describe('shared/testing/skeleton', () => {
  it.each([
    ['standing', standingPose],
    ['squatBottom', squatBottomPose],
    ['armsUp', armsUpPose],
    ['duck', duckPose],
    ['jump', jumpPose],
  ] as const)('%s has 33 landmarks', (_name, factory) => {
    expect(factory()).toHaveLength(LANDMARK_COUNT)
  })

  it('blankPose defaults to invisible', () => {
    expect(blankPose()[0]?.visibility).toBe(0)
    expect(blankPose(1)[0]?.visibility).toBe(1)
  })

  it('squat hips lower than standing', () => {
    expect(midHipY(squatBottomPose())!).toBeGreaterThan(midHipY(standingPose())!)
  })

  it('jump hips higher than standing', () => {
    expect(midHipY(jumpPose())!).toBeLessThan(midHipY(standingPose())!)
  })

  it('duck nose lower than standing', () => {
    expect(duckPose()[0]!.y).toBeGreaterThan(standingPose()[0]!.y)
  })

  it('withVisibility masks hips', () => {
    const p = withVisibility(standingPose(), { hips: 0.2 })
    expect(p[23]?.visibility).toBe(0.2)
    expect(p[24]?.visibility).toBe(0.2)
  })

  it('midShoulder above midHip when standing', () => {
    const p = standingPose()
    expect(midShoulderY(p)!).toBeLessThan(midHipY(p)!)
  })

  it('standing has no visible landmarks parked at the canvas origin', () => {
    const p = standingPose()
    for (const lm of p) {
      if ((lm.visibility ?? 0) < 0.4) continue
      expect(lm.x === 0 && lm.y === 0).toBe(false)
    }
  })
})
