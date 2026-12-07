import { describe, expect, it } from 'vitest'
import * as fc from 'fast-check'
import {
  armSignal,
  createArmPumpState,
  updateArmPump,
  ARM_PUMP_LOW,
  ARM_PUMP_HIGH,
} from '../armPump'

describe('armPump', () => {
  it('armSignal = (wristY-shoulderY)/L', () => {
    expect(armSignal(0.5, 0.3, 0.25)).toBeCloseTo(0.8)
  })

  it('counts a full cycle low→high→back', () => {
    let s = createArmPumpState()
    const L = 0.25
    const shoulderY = 0.3
    // low
    s = updateArmPump(
      s,
      { left: { wristY: shoulderY + ARM_PUMP_LOW * L - 0.01, shoulderY }, right: null, L },
      0,
    ).state
    // high
    s = updateArmPump(
      s,
      { left: { wristY: shoulderY + ARM_PUMP_HIGH * L + 0.01, shoulderY }, right: null, L },
      100,
    ).state
    // back below low threshold to complete the cycle
    const r = updateArmPump(
      s,
      { left: { wristY: shoulderY + ARM_PUMP_LOW * L - 0.02, shoulderY }, right: null, L },
      200,
    )
    expect(r.output.leftCycle).toBe(true)
    expect(r.output.power).toBeGreaterThanOrEqual(0)
  })

  it.each([-0.5, -0.3, 0, 0.4, 0.8] as const)('signal at a=%s is finite', (a) => {
    expect(Number.isFinite(armSignal(0.3 + a, 0.3, 1))).toBe(true)
  })

  it('property: power ≥ 0', () => {
    fc.assert(
      fc.property(
        fc.array(fc.double({ min: -0.6, max: 0.6, noNaN: true }), {
          minLength: 3,
          maxLength: 30,
        }),
        (seq) => {
          let s = createArmPumpState()
          const L = 1
          const shoulderY = 0
          for (let i = 0; i < seq.length; i++) {
            s = updateArmPump(
              s,
              {
                left: { wristY: seq[i]!, shoulderY },
                right: { wristY: seq[i]!, shoulderY },
                L,
              },
              i * 40,
            ).state
          }
          const r = updateArmPump(
            s,
            { left: { wristY: 0, shoulderY }, right: null, L },
            seq.length * 40,
          )
          return r.output.power >= 0
        },
      ),
    )
  })
})
