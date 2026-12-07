import { describe, expect, it } from 'vitest'
import * as fc from 'fast-check'
import {
  createHipDropState,
  hipDropSignal,
  updateHipDrop,
  HIP_DROP_THETA_DOWN,
  HIP_DROP_THETA_UP,
  HIP_DROP_THETA_DOWN_BEGINNER,
} from '../hipDrop'

describe('hipDrop', () => {
  it('signal is (hipY-hipY0)/L0', () => {
    expect(hipDropSignal(0.7, 0.5, 0.25)).toBeCloseTo(0.8)
    expect(hipDropSignal(0.5, 0.5, 0.25)).toBe(0)
  })

  it('returns 0 for tiny L0', () => {
    expect(hipDropSignal(1, 0, 0)).toBe(0)
  })

  it('counts a rep after down dwell then up', () => {
    let s = createHipDropState()
    s = updateHipDrop(s, 0.4, 0).state
    s = updateHipDrop(s, 0.4, 120).state
    expect(s.hysteresis.active).toBe(true)
    const r = updateHipDrop(s, 0.05, 200)
    expect(r.output.repCompleted).toBe(true)
    expect(r.output.reps).toBe(1)
  })

  it('beginner uses lower θ_d', () => {
    let s = createHipDropState()
    s = updateHipDrop(s, HIP_DROP_THETA_DOWN_BEGINNER, 0, { beginner: true, dwellMs: 0 }).state
    expect(s.hysteresis.active).toBe(true)
  })

  it.each([
    [0.0, false],
    [0.12, false],
    [0.35, true],
    [0.5, true],
  ] as const)('signal %s crosses down threshold → active candidate/enter with dwell0: %s', (sig, expectActive) => {
    const r = updateHipDrop(createHipDropState(), sig, 0, { dwellMs: 0 })
    expect(r.output.active).toBe(expectActive)
  })

  it('property: signal scales inversely with L0', () => {
    fc.assert(
      fc.property(
        fc.double({ min: 0.01, max: 2, noNaN: true }),
        fc.double({ min: 0.05, max: 1, noNaN: true }),
        (delta, L0) => {
          const s = hipDropSignal(0.5 + delta, 0.5, L0)
          return Math.abs(s - delta / L0) < 1e-9
        },
      ),
    )
  })

  it('property: no double-count without leaving up band', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 20 }), (n) => {
        let s = createHipDropState()
        const c = { dwellMs: 0, refractoryMs: 0 }
        s = updateHipDrop(s, HIP_DROP_THETA_DOWN + 0.1, 0, c).state
        s = updateHipDrop(s, HIP_DROP_THETA_UP - 0.01, 10, c).state
        expect(s.reps).toBe(1)
        for (let i = 0; i < n; i++) {
          s = updateHipDrop(s, HIP_DROP_THETA_UP - 0.01, 20 + i, c).state
        }
        return s.reps === 1
      }),
    )
  })

  it('exports roadmap thresholds', () => {
    expect(HIP_DROP_THETA_DOWN).toBe(0.35)
    expect(HIP_DROP_THETA_UP).toBe(0.12)
    expect(HIP_DROP_THETA_DOWN_BEGINNER).toBe(0.25)
  })
})
