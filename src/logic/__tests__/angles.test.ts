import { describe, expect, it } from 'vitest'
import {
  angleDegrees,
  kneeAngleFromLandmarks,
  smoothAngle,
  type LandmarkLike,
} from '../angles'

describe('angleDegrees', () => {
  it('returns 180 for a straight line', () => {
    expect(angleDegrees({ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 })).toBeCloseTo(
      180,
      5,
    )
  })

  it('returns 90 for a right angle', () => {
    expect(angleDegrees({ x: 0, y: 1 }, { x: 0, y: 0 }, { x: 1, y: 0 })).toBeCloseTo(
      90,
      5,
    )
  })

  it('returns NaN for a zero-length segment', () => {
    expect(angleDegrees({ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 1, y: 0 })).toBeNaN()
  })
})

describe('smoothAngle', () => {
  it('seeds with the first sample', () => {
    expect(smoothAngle(null, 120, 0.3)).toBe(120)
  })

  it('applies EMA toward the new sample', () => {
    const next = smoothAngle(100, 200, 0.5)
    expect(next).toBeCloseTo(150, 5)
  })
})

describe('kneeAngleFromLandmarks', () => {
  function makeLandmarks(leftDeg: number, rightDeg: number): LandmarkLike[] {
    const landmarks: LandmarkLike[] = Array.from({ length: 33 }, () => ({
      x: 0,
      y: 0,
      visibility: 1,
    }))

    // Left: hip above knee above ankle vertically → 180°; bend via ankle offset.
    landmarks[23] = { x: 0.4, y: 0.4, visibility: 1 }
    landmarks[25] = { x: 0.4, y: 0.6, visibility: 1 }
    // For leftDeg ≈ 180, ankle under knee; for 90, ankle to the side.
    const leftRad = ((180 - leftDeg) * Math.PI) / 180
    landmarks[27] = {
      x: 0.4 + Math.sin(leftRad) * 0.2,
      y: 0.6 + Math.cos(leftRad) * 0.2,
      visibility: 1,
    }

    landmarks[24] = { x: 0.6, y: 0.4, visibility: 1 }
    landmarks[26] = { x: 0.6, y: 0.6, visibility: 1 }
    const rightRad = ((180 - rightDeg) * Math.PI) / 180
    landmarks[28] = {
      x: 0.6 - Math.sin(rightRad) * 0.2,
      y: 0.6 + Math.cos(rightRad) * 0.2,
      visibility: 1,
    }

    return landmarks
  }

  it('averages left and right knee angles when both are visible', () => {
    const landmarks = makeLandmarks(180, 180)
    const angle = kneeAngleFromLandmarks(landmarks)
    expect(angle).not.toBeNull()
    expect(angle!).toBeCloseTo(180, 0)
  })

  it('ignores low-visibility sides', () => {
    const landmarks = makeLandmarks(90, 180)
    landmarks[23].visibility = 0.1
    landmarks[25].visibility = 0.1
    landmarks[27].visibility = 0.1
    const angle = kneeAngleFromLandmarks(landmarks, 0.5)
    expect(angle).toBeCloseTo(180, 0)
  })
})
