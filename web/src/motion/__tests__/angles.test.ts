import { describe, expect, it } from 'vitest'
import * as fc from 'fast-check'
import {
  angleDegrees,
  kneeAngleFromLandmarks,
  smoothAngle,
  PoseLandmarkIndex,
} from '../angles'

describe('motion/angles re-exports', () => {
  it('angleDegrees right angle', () => {
    expect(angleDegrees({ x: 0, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 1 })).toBeCloseTo(90)
  })

  it('smoothAngle seeds and blends', () => {
    expect(smoothAngle(null, 10, 0.5)).toBe(10)
    expect(smoothAngle(10, 20, 0.5)).toBe(15)
  })

  it('exports PoseLandmarkIndex', () => {
    expect(PoseLandmarkIndex.LEFT_KNEE).toBe(25)
  })

  it.each([0, 45, 90, 135, 180] as const)('angle near %s for constructed points', (deg) => {
    const rad = (deg * Math.PI) / 180
    const aa = { x: -1, y: 0 }
    const bb = { x: 0, y: 0 }
    const cc = { x: Math.cos(rad), y: Math.sin(rad) }
    // angle at origin between (-1,0) and (cos,sin): for deg=0 → 180, for deg=90 → 90
    const got = angleDegrees(aa, bb, cc)
    expect(got).toBeCloseTo(180 - deg, 5)
  })

  it('property: smoothAngle stays in convex hull of samples', () => {
    fc.assert(
      fc.property(
        fc.array(fc.double({ min: 0, max: 180, noNaN: true }), { minLength: 1, maxLength: 20 }),
        fc.double({ min: 0, max: 1, noNaN: true }),
        (samples, alpha) => {
          let prev: number | null = null
          let min = Infinity
          let max = -Infinity
          for (const s of samples) {
            min = Math.min(min, s)
            max = Math.max(max, s)
            prev = smoothAngle(prev, s, alpha)
          }
          return prev !== null && prev >= min - 1e-6 && prev <= max + 1e-6
        },
      ),
    )
  })

  it('kneeAngleFromLandmarks null when empty', () => {
    expect(kneeAngleFromLandmarks([])).toBeNull()
  })
})
