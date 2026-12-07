import { describe, expect, it } from 'vitest'
import * as fc from 'fast-check'
import {
  createHysteresisState,
  updateHysteresis,
  DEFAULT_HYSTERESIS_DWELL_MS,
  DEFAULT_HYSTERESIS_REFRACTORY_MS,
} from '../hysteresis'

const cfg = { thetaEnter: 0.35, thetaExit: 0.12 }

describe('hysteresis', () => {
  it('starts inactive', () => {
    const s = createHysteresisState()
    expect(s.active).toBe(false)
    expect(s.enterCandidateSinceMs).toBeNull()
  })

  it('does not enter without dwell', () => {
    let s = createHysteresisState()
    const r = updateHysteresis(s, 0.5, 0, cfg)
    expect(r.output.active).toBe(false)
    expect(r.output.entered).toBe(false)
    s = r.state
    const r2 = updateHysteresis(s, 0.5, DEFAULT_HYSTERESIS_DWELL_MS - 1, cfg)
    expect(r2.output.entered).toBe(false)
  })

  it('enters after dwell while s ≥ θ_enter', () => {
    let s = createHysteresisState()
    s = updateHysteresis(s, 0.5, 0, cfg).state
    const r = updateHysteresis(s, 0.5, DEFAULT_HYSTERESIS_DWELL_MS, cfg)
    expect(r.output.entered).toBe(true)
    expect(r.output.active).toBe(true)
  })

  it('exits when s ≤ θ_exit', () => {
    let s = createHysteresisState()
    s = updateHysteresis(s, 0.5, 0, cfg).state
    s = updateHysteresis(s, 0.5, 120, cfg).state
    const r = updateHysteresis(s, 0.1, 200, cfg)
    expect(r.output.exited).toBe(true)
    expect(r.output.active).toBe(false)
    expect(r.state.refractoryUntilMs).toBe(200 + DEFAULT_HYSTERESIS_REFRACTORY_MS)
  })

  it('suppresses re-entry during refractory', () => {
    let s = createHysteresisState()
    s = updateHysteresis(s, 0.5, 0, cfg).state
    s = updateHysteresis(s, 0.5, 120, cfg).state
    s = updateHysteresis(s, 0.05, 200, cfg).state
    const during = updateHysteresis(s, 0.5, 200 + 100, cfg)
    expect(during.output.entered).toBe(false)
    s = during.state
    s = updateHysteresis(s, 0.5, 200 + DEFAULT_HYSTERESIS_REFRACTORY_MS, cfg).state
    const after = updateHysteresis(
      s,
      0.5,
      200 + DEFAULT_HYSTERESIS_REFRACTORY_MS + DEFAULT_HYSTERESIS_DWELL_MS,
      cfg,
    )
    expect(after.output.entered).toBe(true)
  })

  it('resets enter candidate when s drops below θ_enter', () => {
    let s = createHysteresisState()
    s = updateHysteresis(s, 0.5, 0, cfg).state
    s = updateHysteresis(s, 0.2, 50, cfg).state
    expect(s.enterCandidateSinceMs).toBeNull()
  })

  it.each([
    [0.35, true],
    [0.34, false],
    [1.0, true],
    [0.0, false],
  ] as const)('enter candidate at s=%s → candidate=%s', (sVal, expectCandidate) => {
    const r = updateHysteresis(createHysteresisState(), sVal, 0, cfg)
    expect(r.state.enterCandidateSinceMs !== null).toBe(expectCandidate)
  })

  it('property: never active when always below exit', () => {
    fc.assert(
      fc.property(fc.array(fc.double({ min: -1, max: cfg.thetaExit, noNaN: true }), { minLength: 1, maxLength: 40 }), (vals) => {
        let s = createHysteresisState()
        for (let i = 0; i < vals.length; i++) {
          s = updateHysteresis(s, vals[i]!, i * 50, cfg).state
        }
        return s.active === false
      }),
    )
  })

  it('property: θ_exit < θ_enter is required for stable inactive→active→inactive', () => {
    fc.assert(
      fc.property(fc.double({ min: 0.2, max: 0.9, noNaN: true }), (enter) => {
        const exit = enter * 0.4
        let s = createHysteresisState()
        const c = { thetaEnter: enter, thetaExit: exit, dwellMs: 0, refractoryMs: 0 }
        s = updateHysteresis(s, enter + 0.01, 0, c).state
        expect(s.active).toBe(true)
        s = updateHysteresis(s, exit - 0.01, 10, c).state
        expect(s.active).toBe(false)
        return true
      }),
    )
  })
})
