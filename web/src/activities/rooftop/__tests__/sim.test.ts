import { describe, expect, it } from 'vitest'
import { AI_SUCCESS, buildTrack, planAi, runRace, runnerResult } from '../sim'

describe('rooftop sim', () => {
  it('builds one shared track and finishes a perfect race', () => {
    const track = buildTrack(1)
    expect(track.length).toBeGreaterThan(10)
    expect(buildTrack(1)).toEqual(track)
    const race = runRace(1, ['perfect', 'perfect'])
    const a = runnerResult(race, 0)
    const b = runnerResult(race, 1)
    expect(a.finished).toBe(true)
    expect(b).toEqual(a)
    expect(a.ms).toBeLessThan(60_000)
    expect(a.misses).toBe(0)
    expect(runRace(1, ['perfect']).tMs).toBe(race.tMs)
  })

  it('a missed hurdle costs time and the lanes stay identical', () => {
    const perfect = runnerResult(runRace(3, ['perfect']), 0)
    const sloppy = runnerResult(runRace(3, [{ ai: 'easy', planSeed: 2 }]), 0)
    expect(sloppy.ms).toBeGreaterThan(perfect.ms)
    const track = buildTrack(3)
    expect(track.map((o) => o.z)).toEqual(buildTrack(3).map((o) => o.z))
  })

  it('AI success stays within 5 points of the target over 1000 obstacles', () => {
    const track = Array.from({ length: 1000 }, (_, i) => ({ z: 20 + i * 12, kind: 'hurdle' as const }))
    for (const difficulty of ['easy', 'normal', 'hard'] as const) {
      const plan = planAi(track, 7, difficulty)
      const rate = plan.filter(Boolean).length / plan.length
      expect(Math.abs(rate - AI_SUCCESS[difficulty])).toBeLessThanOrEqual(0.05)
    }
  })
})
