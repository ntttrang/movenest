import { describe, expect, it } from 'vitest'
import { OneEuroFilter1D, WRIST_ONE_EURO, LandmarkSmoother } from '../filters'

describe('OneEuroFilter1D', () => {
  it('passes the first sample through and damps a spike', () => {
    const f = new OneEuroFilter1D()
    expect(f.filter(0, 0.5)).toBeCloseTo(0.5, 5)
    const spiked = f.filter(16, 0.9)
    expect(spiked).toBeLessThan(0.9)
    expect(spiked).toBeGreaterThan(0.5)
  })

  it('wrist filter tracks a step faster than the default filter', () => {
    const wrist = new OneEuroFilter1D(WRIST_ONE_EURO)
    const slow = new OneEuroFilter1D()
    wrist.filter(0, 0)
    slow.filter(0, 0)
    const w = wrist.filter(16, 1)
    const s = slow.filter(16, 1)
    expect(w).toBeGreaterThan(s)
  })
})

describe('LandmarkSmoother per-joint', () => {
  it('applies wrist params to index 15', () => {
    const s = new LandmarkSmoother(undefined, new Map([[15, WRIST_ONE_EURO]]))
    const joints = Array.from({ length: 17 }, () => ({ x: 0.5, y: 0.5, v: 1 }))
    s.smooth(0, joints)
    const moved = joints.map((j, idx) => (idx === 15 ? { ...j, x: 0.9 } : j))
    const out = s.smooth(16, moved)
    // Wrist should track faster than a default-filtered joint would
    expect(out[15]!.x).toBeGreaterThan(0.55)
  })
})
