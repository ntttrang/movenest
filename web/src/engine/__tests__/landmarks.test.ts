import { describe, expect, it } from 'vitest'
import type { LandmarkLike } from '../../logic/angles'
import {
  checkFraming,
  hipDropInTorsos,
  poseMetrics,
  sortPosesLeftToRight,
} from '../landmarks'

function lm(x: number, y: number, visibility = 1): LandmarkLike {
  return { x, y, visibility }
}

function torsoPose(centerX: number, shoulderY = 0.3, hipY = 0.55): LandmarkLike[] {
  const p = Array.from({ length: 33 }, () => lm(0, 0, 0))
  p[11] = lm(centerX - 0.05, shoulderY)
  p[12] = lm(centerX + 0.05, shoulderY)
  p[23] = lm(centerX - 0.04, hipY)
  p[24] = lm(centerX + 0.04, hipY)
  p[25] = lm(centerX - 0.04, hipY + 0.15)
  p[26] = lm(centerX + 0.04, hipY + 0.15)
  return p
}

describe('engine/landmarks', () => {
  it('computes torso length from mid-shoulder to mid-hip', () => {
    const m = poseMetrics(torsoPose(0.5, 0.3, 0.5))
    expect(m.torsoLength).not.toBeNull()
    expect(m.torsoLength!).toBeCloseTo(0.2, 2)
    expect(m.torsoCenterX).toBeCloseTo(0.5, 2)
  })

  it('sorts poses left-to-right on the mirrored stage (higher raw X first)', () => {
    const leftOfScreen = torsoPose(0.7)
    const rightOfScreen = torsoPose(0.3)
    const sorted = sortPosesLeftToRight([rightOfScreen, leftOfScreen])
    expect(poseMetrics(sorted[0]!).torsoCenterX).toBeGreaterThan(0.5)
    expect(poseMetrics(sorted[1]!).torsoCenterX).toBeLessThan(0.5)
  })

  it('reports framing gaps when knees are missing', () => {
    const pose = torsoPose(0.5)
    pose[25] = lm(0, 0, 0)
    pose[26] = lm(0, 0, 0)
    const status = checkFraming(pose)
    expect(status.ok).toBe(false)
    expect(status.missing).toContain('knees')
  })

  it('measures hip drop in torso lengths', () => {
    const standing = torsoPose(0.5, 0.3, 0.5)
    const baseline = poseMetrics(standing).midHip!.y
    const deep = torsoPose(0.5, 0.3, 0.5 + 0.1)
    const drop = hipDropInTorsos(deep, baseline)
    expect(drop).not.toBeNull()
    expect(drop!).toBeCloseTo(0.1 / 0.3, 2)  // L grows as hip drops
  })
})
