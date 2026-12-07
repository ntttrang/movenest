import { describe, expect, it } from 'vitest'
import type { LandmarkLike } from '../../logic/angles'
import { detectDuckJump, isStill, motionEnergy, mulberry32 } from '../motion'

function lm(x: number, y: number, visibility = 1): LandmarkLike {
  return { x, y, visibility }
}

function pose(noseY: number, hipY: number): LandmarkLike[] {
  const p = Array.from({ length: 33 }, () => lm(0, 0, 0))
  p[0] = lm(0.5, noseY)
  p[11] = lm(0.45, hipY - 0.25)
  p[12] = lm(0.55, hipY - 0.25)
  p[23] = lm(0.45, hipY)
  p[24] = lm(0.55, hipY)
  return p
}

describe('engine/motion', () => {
  it('detects duck and jump with torso-scaled thresholds', () => {
    expect(detectDuckJump(pose(0.45, 0.6), 0.3, 0.6)).toBe('duck')
    expect(detectDuckJump(pose(0.2, 0.45), 0.3, 0.6)).toBe('jump')
    expect(detectDuckJump(pose(0.3, 0.6), 0.3, 0.6)).toBeNull()
  })

  it('requires nose visibility for duck/jump', () => {
    const p = pose(0.45, 0.6)
    p[0] = lm(0.5, 0.45, 0.1)
    expect(detectDuckJump(p, 0.3, 0.6)).toBeNull()
  })

  it('reports stillness from low motion energy', () => {
    const a = pose(0.3, 0.6)
    const b = pose(0.301, 0.601)
    expect(isStill(motionEnergy(b, a))).toBe(true)
    const c = pose(0.4, 0.7)
    expect(isStill(motionEnergy(c, a))).toBe(false)
  })

  it('mulberry32 is deterministic', () => {
    const a = mulberry32(42)
    const b = mulberry32(42)
    expect([a(), a(), a()]).toEqual([b(), b(), b()])
  })
})
