import { describe, expect, it } from 'vitest'
import {
  createYogaActivity,
  jointAccuracy,
  poseAccuracy,
  YOGA_POSES,
} from '../yogaActivity'
import type { LandmarkLike } from '../../logic/angles'

function lm(x: number, y: number, visibility = 1): LandmarkLike {
  return { x, y, visibility }
}

/** Chair-shaped pose with knees and torso lean near 100°. */
function chairPose(): LandmarkLike[] {
  const pose = Array.from({ length: 33 }, () => lm(0, 0, 0))
  const rad = (100 * Math.PI) / 180
  // Hips
  pose[23] = lm(0.45, 0.45)
  pose[24] = lm(0.55, 0.45)
  // Knees below hips
  pose[25] = lm(0.45, 0.65)
  pose[26] = lm(0.55, 0.65)
  // Ankles placed for ~100° knee angles
  pose[27] = lm(0.45 + Math.sin(Math.PI - rad), 0.65 + Math.cos(Math.PI - rad))
  pose[28] = lm(0.55 + Math.sin(Math.PI - rad), 0.65 + Math.cos(Math.PI - rad))
  // Shoulders: angle at left hip (11-23-25) ≈ 100°
  pose[11] = lm(0.45 + Math.sin(rad), 0.45 - Math.cos(rad))
  pose[12] = lm(0.55, 0.2)
  pose[13] = lm(0.35, 0.3)
  pose[14] = lm(0.65, 0.3)
  pose[15] = lm(0.3, 0.4)
  pose[16] = lm(0.7, 0.4)
  return pose
}

describe('yogaActivity', () => {
  it('scores joint accuracy from angle error vs tolerance', () => {
    const joint = YOGA_POSES.chair.joints[0]!
    const perfect = chairPose()
    const acc = jointAccuracy(perfect, joint)
    expect(acc).not.toBeNull()
    expect(acc!).toBeGreaterThan(0.85)
    expect(poseAccuracy(perfect, YOGA_POSES.chair)!).toBeGreaterThanOrEqual(0.8)
  })

  it('accumulates hold time while accuracy stays above threshold', () => {
    const yoga = createYogaActivity('chair')
    let state = yoga.init(1, 0)
    const good = chairPose()
    state = yoga.step(state, [good], 0)
    for (let t = 50; t <= 800; t += 50) {
      state = yoga.step(state, [good], t)
    }
    const p = state.players[0]!
    expect(p.bestHoldMs).toBeGreaterThanOrEqual(500)
    const score = yoga.result(state, 0)
    expect(score?.kind).toBe('hold')
    if (score?.kind === 'hold') {
      expect(score.bestHoldMs).toBeGreaterThanOrEqual(500)
      expect(score.avgAccuracy).toBeGreaterThan(0.5)
    }
  })

  it('returns null accuracy when landmarks are missing', () => {
    const empty = Array.from({ length: 33 }, () => lm(0, 0, 0))
    expect(poseAccuracy(empty, YOGA_POSES.tree)).toBeNull()
  })

  it('uses a near-straight standing knee for Tree (not an acute target)', () => {
    const standing = YOGA_POSES.tree.joints.find((j) => j.label === 'standing knee')
    const lifted = YOGA_POSES.tree.joints.find((j) => j.label === 'lifted leg')
    expect(standing?.targetDeg).toBeGreaterThan(150)
    expect(lifted?.targetDeg).toBeLessThan(90)
    expect(YOGA_POSES.tree.mirrorJoints?.length).toBeGreaterThan(0)
  })
})
