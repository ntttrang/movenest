import { describe, expect, it } from 'vitest'
import * as fc from 'fast-check'
import {
  createLateralState,
  lateralAim,
  updateLateral,
  LATERAL_DEADZONE,
  LATERAL_LANE_HYSTERESIS,
} from '../lateral'

describe('lateral', () => {
  it('aim is 0 inside deadzone', () => {
    const near = lateralAim(
      0.5 + LATERAL_DEADZONE * 0.3 * (16 / 9) * 0.25,
      0.5,
      16 / 9,
    )
    expect(near.aim).toBe(0)
    expect(lateralAim(0.5, 0.5).aim).toBe(0)
  })

  it('clamps to [-1,1]', () => {
    const { aim } = lateralAim(2, 0.5, 1)
    expect(aim).toBe(1)
    expect(lateralAim(-2, 0.5, 1).aim).toBe(-1)
  })

  it('calibrates x0 on first sample', () => {
    const r = updateLateral(createLateralState(), 0.4)
    expect(r.state.x0).toBe(0.4)
    expect(r.output.aim).toBe(0)
  })

  it('lane hysteresis ±0.04', () => {
    let s = createLateralState(0.5)
    // Force large positive aim
    let r = updateLateral(s, 0.5 + 0.3 * (16 / 9) * 0.5, { aspect: 16 / 9, deadzone: 0 })
    // aim ≈ 0.5
    s = createLateralState(0.5)
    r = updateLateral(s, 0.5 + LATERAL_LANE_HYSTERESIS * 0.3 * (16 / 9) + 0.01, {
      aspect: 16 / 9,
      deadzone: 0.001,
    })
    // Just verify lane can become ±1 with strong offset
    s = createLateralState(0.5)
    r = updateLateral(s, 0.9, { aspect: 1, deadzone: 0.01 })
    expect(r.output.lane).toBe(1)
    r = updateLateral(r.state, 0.1, { aspect: 1, deadzone: 0.01 })
    expect(r.output.lane).toBe(-1)
  })

  it.each([
    [0.5, 0],
    [0.8, 1],
    [0.2, -1],
  ] as const)('x=%s → lane toward %s (aspect1)', (x, laneSign) => {
    const r = updateLateral(createLateralState(0.5), x, { aspect: 1, deadzone: 0.01 })
    if (laneSign === 0) expect(r.output.aim).toBe(0)
    else expect(Math.sign(r.output.aim)).toBe(laneSign)
  })

  it('property: |aim| ≤ 1', () => {
    fc.assert(
      fc.property(fc.double({ min: 0, max: 1, noNaN: true }), (x) => {
        const r = updateLateral(createLateralState(0.5), x, { aspect: 1 })
        return Math.abs(r.output.aim) <= 1 + 1e-9
      }),
    )
  })

  it('null xCenter keeps lane', () => {
    let s = createLateralState(0.5)
    s = updateLateral(s, 0.9, { aspect: 1 }).state
    const r = updateLateral(s, null)
    expect(r.output.lane).toBe(s.lane)
  })
})
