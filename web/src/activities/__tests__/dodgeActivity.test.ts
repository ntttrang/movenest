import { describe, expect, it } from 'vitest'
import { detectDuckJump, dodgeActivity } from '../dodgeActivity'
import type { LandmarkLike } from '../../logic/angles'

function lm(x: number, y: number, visibility = 1): LandmarkLike {
  return { x, y, visibility }
}

function pose(noseY: number, hipY: number): LandmarkLike[] {
  const p = Array.from({ length: 33 }, () => lm(0, 0, 0))
  p[0] = lm(0.5, noseY)
  p[23] = lm(0.45, hipY)
  p[24] = lm(0.55, hipY)
  return p
}

describe('dodgeActivity', () => {
  it('detects duck when nose drops and jump when hips rise', () => {
    expect(detectDuckJump(pose(0.45, 0.6), 0.3, 0.6)).toBe('duck')
    expect(detectDuckJump(pose(0.2, 0.45), 0.3, 0.6)).toBe('jump')
    expect(detectDuckJump(pose(0.3, 0.6), 0.3, 0.6)).toBeNull()
  })

  it('finishes after the timed round', () => {
    const state = dodgeActivity.init(1, 1000)
    expect(dodgeActivity.isComplete?.(state)).toBe(false)
    const done = dodgeActivity.step(state, [], 1000 + 45_000)
    expect(dodgeActivity.isComplete?.(done)).toBe(true)
  })
})
