import { describe, expect, it } from 'vitest'
import * as fc from 'fast-check'
import {
  createShoulderDropState,
  shoulderDropSignal,
  updateShoulderDrop,
  SHOULDER_DROP_THETA_DOWN,
  SHOULDER_DROP_THETA_UP,
  SHOULDER_SWITCH_IN_MS,
  SHOULDER_SWITCH_OUT_MS,
} from '../shoulderDrop'

const base = {
  hipY: 0.55,
  hipY0: 0.55,
  shoulderY: 0.3,
  shoulderY0: 0.3,
  L0: 0.25,
  hipsUsable: true,
}

describe('shoulderDrop', () => {
  it('signal matches formula', () => {
    expect(shoulderDropSignal(0.4, 0.3, 0.25)).toBeCloseTo(0.4)
  })

  it('stays on hips while usable', () => {
    let s = createShoulderDropState()
    const r = updateShoulderDrop(s, { ...base, hipY: 0.55 + 0.4 * 0.25 }, 0, {
      dwellMs: 0,
    })
    expect(r.output.source).toBe('hip')
    expect(r.output.active).toBe(true)
  })

  it('switches to shoulders after hips unusable 300ms', () => {
    let s = createShoulderDropState()
    s = updateShoulderDrop(s, { ...base, hipsUsable: false }, 0).state
    expect(s.source).toBe('hip')
    s = updateShoulderDrop(s, { ...base, hipsUsable: false }, SHOULDER_SWITCH_IN_MS).state
    expect(s.source).toBe('shoulder')
  })

  it('switches back after hips usable 500ms', () => {
    let s = createShoulderDropState()
    s = updateShoulderDrop(s, { ...base, hipsUsable: false }, 0).state
    s = updateShoulderDrop(s, { ...base, hipsUsable: false }, SHOULDER_SWITCH_IN_MS).state
    expect(s.source).toBe('shoulder')
    s = updateShoulderDrop(s, { ...base, hipsUsable: true }, SHOULDER_SWITCH_IN_MS + 1).state
    s = updateShoulderDrop(
      s,
      { ...base, hipsUsable: true },
      SHOULDER_SWITCH_IN_MS + 1 + SHOULDER_SWITCH_OUT_MS,
    ).state
    expect(s.source).toBe('hip')
  })

  it('counts shoulder reps with θ_d=0.30', () => {
    let s = createShoulderDropState()
    s = updateShoulderDrop(s, { ...base, hipsUsable: false }, 0).state
    s = updateShoulderDrop(s, { ...base, hipsUsable: false }, SHOULDER_SWITCH_IN_MS).state
    const deep = {
      ...base,
      hipsUsable: false,
      shoulderY: base.shoulderY0 + SHOULDER_DROP_THETA_DOWN * base.L0 + 0.01,
    }
    s = updateShoulderDrop(s, deep, SHOULDER_SWITCH_IN_MS + 10, { dwellMs: 0 }).state
    const up = {
      ...base,
      hipsUsable: false,
      shoulderY: base.shoulderY0 + (SHOULDER_DROP_THETA_UP - 0.01) * base.L0,
    }
    const r = updateShoulderDrop(s, up, SHOULDER_SWITCH_IN_MS + 20, { dwellMs: 0 })
    expect(r.output.source).toBe('shoulder')
    expect(r.output.repCompleted).toBe(true)
  })

  it.each([0, 100, 299])('still hip source at t=%sms unusable', (t) => {
    let s = createShoulderDropState()
    s = updateShoulderDrop(s, { ...base, hipsUsable: false }, 0).state
    s = updateShoulderDrop(s, { ...base, hipsUsable: false }, t).state
    expect(s.source).toBe('hip')
  })

  it('property: shoulder signal = Δy/L0', () => {
    fc.assert(
      fc.property(
        fc.double({ min: -0.5, max: 0.5, noNaN: true }),
        fc.double({ min: 0.05, max: 1, noNaN: true }),
        (d, L0) => Math.abs(shoulderDropSignal(0.3 + d, 0.3, L0) - d / L0) < 1e-9,
      ),
    )
  })

  it('exports thresholds', () => {
    expect(SHOULDER_DROP_THETA_DOWN).toBe(0.3)
    expect(SHOULDER_DROP_THETA_UP).toBe(0.1)
  })
})
