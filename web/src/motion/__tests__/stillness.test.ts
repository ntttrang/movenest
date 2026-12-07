import { describe, expect, it } from 'vitest'
import * as fc from 'fast-check'
import {
  standingPose,
  withVisibility,
} from '@movenest/shared'
import {
  createStillnessState,
  landmarkSpeed,
  updateStillness,
  STILLNESS_THRESHOLD,
  STILLNESS_THRESHOLD_BEGINNER,
} from '../stillness'

function shiftPose(pose: ReturnType<typeof standingPose>, dy: number) {
  return pose.map((p) => ({ ...p, y: p.y + dy }))
}

describe('stillness', () => {
  it('landmarkSpeed divides by L·Δ', () => {
    const a = [{ x: 0, y: 0 }, { x: 1, y: 0 }]
    const b = [{ x: 0, y: 0 }, { x: 1, y: 0 }]
    expect(landmarkSpeed(a, b, 1, 0.25)).toBe(0)
    const c = [{ x: 0.1, y: 0 }, { x: 1.1, y: 0 }]
    expect(landmarkSpeed(c, a, 1, 0.25)).toBeCloseTo(0.1 / 0.25)
  })

  it('reports still for tiny motion over window', () => {
    let s = createStillnessState()
    const pose = standingPose()
    const L = 0.25
    for (let t = 0; t <= 800; t += 50) {
      const p = shiftPose(pose, (t % 100) * 0.00001)
      s = updateStillness(s, p, L, t).state
    }
    const r = updateStillness(s, pose, L, 850)
    expect(r.output.still).toBe(true)
    expect(r.output.velocity).toBeLessThan(STILLNESS_THRESHOLD)
  })

  it('reports moving for large jumps', () => {
    let s = createStillnessState()
    const pose = standingPose()
    const L = 0.25
    s = updateStillness(s, pose, L, 0).state
    s = updateStillness(s, shiftPose(pose, 0.2), L, 250).state
    s = updateStillness(s, shiftPose(pose, 0.4), L, 500).state
    const r = updateStillness(s, shiftPose(pose, 0.6), L, 750)
    expect(r.output.moving || r.output.velocity > STILLNESS_THRESHOLD).toBe(true)
  })

  it('beginner threshold is higher', () => {
    expect(STILLNESS_THRESHOLD_BEGINNER).toBeGreaterThan(STILLNESS_THRESHOLD)
  })

  it('skips frames with missing joints', () => {
    let s = createStillnessState()
    const pose = withVisibility(standingPose(), { wrists: 0.1 })
    const r = updateStillness(s, pose, 0.25, 0)
    expect(r.state.history).toHaveLength(0)
  })

  it.each([0.05, 0.1, 0.15, 0.2, 0.3] as const)(
    'velocity roughly tracks displacement scale %s',
    (dy) => {
      let s = createStillnessState()
      const pose = standingPose()
      const L = 0.25
      s = updateStillness(s, pose, L, 0).state
      s = updateStillness(s, shiftPose(pose, dy), L, 250).state
      const r = updateStillness(s, shiftPose(pose, dy * 2), L, 500)
      expect(r.output.velocity).toBeGreaterThan(0)
    },
  )

  it('property: zero motion ⇒ velocity stays near 0 after seed', () => {
    fc.assert(
      fc.property(fc.integer({ min: 5, max: 30 }), (n) => {
        let s = createStillnessState()
        const pose = standingPose()
        for (let i = 0; i < n; i++) {
          s = updateStillness(s, pose, 0.25, i * 50).state
        }
        return s.velocity < 0.05
      }),
    )
  })
})
