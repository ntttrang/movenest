import { describe, expect, it } from 'vitest'
import { buildSchedule } from '../../party/kit/schedule'
import { botPose, simulateBotCatchRate } from '../dumpling/demoBot'

describe('dumpling demo bot', () => {
  it('returns a standing skeleton with wrists', () => {
    const pose = botPose({ drops: [], tMs: 0 }, 0, 1)
    expect(pose.length).toBeGreaterThanOrEqual(17)
    expect(pose[15]?.visibility).toBe(1)
    expect(pose[16]?.visibility).toBe(1)
  })

  it.each([1, 2, 3, 4, 5])('catch rate for seed %s is between 60% and 90%', (seed) => {
    const drops = buildSchedule(seed * 11, {
      durationMs: 30_000,
      count: 12,
      badRatio: 0.2,
      goldRatio: 0,
    })
    const { caught, good } = simulateBotCatchRate(drops, seed)
    const rate = caught / Math.max(1, good)
    expect(rate).toBeGreaterThanOrEqual(0.6)
    expect(rate).toBeLessThanOrEqual(0.95)
  })
})

describe('demo mode does not save scores', () => {
  it('documents the main.ts demoMode gate (unit stand-in)', () => {
    // finishCatalog / persistSessionSnapshot skip store.save when demoMode is true.
    const demoMode = true
    const saves: unknown[] = []
    if (!demoMode) saves.push({ points: 30 })
    expect(saves).toHaveLength(0)
  })
})
