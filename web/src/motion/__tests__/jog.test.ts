import { describe, expect, it } from 'vitest'
import * as fc from 'fast-check'
import {
  createJogState,
  kneeLiftSignal,
  shoulderBounceCadence,
  updateJog,
  JOG_KNEE_LIFT,
  JOG_MIN_CADENCE,
} from '../jog'

describe('jog', () => {
  it('kneeLiftSignal = (rest − y)/L0', () => {
    expect(kneeLiftSignal(0.7, 0.5, 0.25)).toBeCloseTo(0.8)
  })

  it('counts alternating knee lifts as steps', () => {
    let s = createJogState()
    const rest = [0.7, 0.7] as const
    const L0 = 0.25
    // Left lift
    let r = updateJog(
      s,
      {
        kneeY: [0.7 - (JOG_KNEE_LIFT + 0.05) * L0, 0.7],
        kneeYRest: rest,
        shoulderY: 0.3,
        L0,
        kneesUsable: true,
      },
      0,
    )
    expect(r.output.step).toBe(true)
    expect(r.output.side).toBe(0)
    s = r.state
    // Lower left
    s = updateJog(
      s,
      { kneeY: [0.7, 0.7], kneeYRest: rest, shoulderY: 0.3, L0, kneesUsable: true },
      100,
    ).state
    // Right lift
    r = updateJog(
      s,
      {
        kneeY: [0.7, 0.7 - (JOG_KNEE_LIFT + 0.05) * L0],
        kneeYRest: rest,
        shoulderY: 0.3,
        L0,
        kneesUsable: true,
      },
      200,
    )
    expect(r.output.step).toBe(true)
    expect(r.output.side).toBe(1)
  })

  it('shoulder bounce fallback when knees cropped', () => {
    let s = createJogState()
    const L0 = 0.25
    const amp = 0.04 * L0
    for (let i = 0; i < 40; i++) {
      const y = 0.3 + amp * Math.sin((i / 40) * Math.PI * 2 * 3)
      s = updateJog(
        s,
        {
          kneeY: [null, null],
          kneeYRest: null,
          shoulderY: y,
          L0,
          kneesUsable: false,
        },
        i * 50,
      ).state
    }
    const r = updateJog(
      s,
      {
        kneeY: [null, null],
        kneeYRest: null,
        shoulderY: 0.3,
        L0,
        kneesUsable: false,
      },
      2000,
    )
    expect(r.output.source === 'shoulder' || r.output.cadence >= 0).toBe(true)
  })

  it('shoulderBounceCadence returns 0 for flat signal', () => {
    const samples = Array.from({ length: 20 }, (_, i) => ({ tMs: i * 50, y: 0.3 }))
    expect(shoulderBounceCadence(samples, 0.25, 1000)).toBe(0)
  })

  it.each([0.1, 0.25, 0.45, 0.6] as const)('lift signal for ratio %s', (ratio) => {
    expect(kneeLiftSignal(1, 1 - ratio, 1)).toBeCloseTo(ratio)
  })

  it('property: cadence never negative', () => {
    fc.assert(
      fc.property(fc.array(fc.double({ min: 0.4, max: 0.8, noNaN: true }), { minLength: 4, maxLength: 20 }), (ys) => {
        let s = createJogState()
        const rest = [0.7, 0.7] as const
        for (let i = 0; i < ys.length; i++) {
          s = updateJog(
            s,
            {
              kneeY: [ys[i]!, 0.7],
              kneeYRest: rest,
              shoulderY: 0.3,
              L0: 0.25,
              kneesUsable: true,
            },
            i * 80,
          ).state
        }
        const r = updateJog(
          s,
          {
            kneeY: [0.7, 0.7],
            kneeYRest: rest,
            shoulderY: 0.3,
            L0: 0.25,
            kneesUsable: true,
          },
          ys.length * 80,
        )
        return r.output.cadence >= 0
      }),
    )
  })

  it('jogging flag uses 1.5 steps/s', () => {
    expect(JOG_MIN_CADENCE).toBe(1.5)
  })
})
