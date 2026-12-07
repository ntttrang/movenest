import { describe, expect, it } from 'vitest'
import { detectDuckJump, dodgeActivity } from '../dodgeActivity'
import type { LandmarkLike } from '../../logic/angles'

function lm(x: number, y: number, visibility = 1): LandmarkLike {
  return { x, y, visibility }
}

function pose(noseY: number, hipY: number, centerX = 0.5): LandmarkLike[] {
  const p = Array.from({ length: 33 }, () => lm(0, 0, 0))
  p[0] = lm(centerX, noseY)
  p[11] = lm(centerX - 0.05, hipY - 0.25)
  p[12] = lm(centerX + 0.05, hipY - 0.25)
  p[23] = lm(centerX - 0.04, hipY)
  p[24] = lm(centerX + 0.04, hipY)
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

  it('counts at most one hit per obstacle while it stays in the band', () => {
    let state = dodgeActivity.init(1, 0)
    // Force calibration complete with baselines.
    state = {
      ...state,
      calibratingUntil: 0,
      nextSpawnAt: 999_999,
      players: [
        {
          ...state.players[0]!,
          baselineNoseY: 0.3,
          baselineHipY: 0.6,
          samples: 20,
        },
      ],
      obstacles: [
        {
          id: 1,
          x: 0.5,
          kind: 'high',
          bornAt: 0,
          resolved: false,
          hitApplied: false,
        },
      ],
      lastTs: 3000,
    }
    // Standing (no duck) under a high bar → miss.
    const standing = [pose(0.3, 0.6)]
    state = dodgeActivity.step(state, standing, 3016)
    expect(state.players[0]!.hits).toBe(1)
    expect(state.obstacles[0]?.hitApplied).toBe(true)
    // Further frames must not keep adding hits.
    state = dodgeActivity.step(state, standing, 3032)
    state = dodgeActivity.step(state, standing, 3048)
    expect(state.players[0]!.hits).toBe(1)
  })

  it('expands player slots when a second person joins mid-round', () => {
    let state = dodgeActivity.init(1, 0)
    state = {
      ...state,
      calibratingUntil: 10_000,
    }
    const two = [pose(0.3, 0.6, 0.7), pose(0.3, 0.6, 0.3)]
    state = dodgeActivity.step(state, two, 100)
    expect(state.players.length).toBe(2)
  })
})
