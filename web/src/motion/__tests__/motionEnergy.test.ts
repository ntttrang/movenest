import { describe, expect, it } from 'vitest'
import * as fc from 'fast-check'
import { standingPose } from '@movenest/shared'
import {
  createMotionEnergyState,
  rawMotionEnergy,
  updateMotionEnergy,
  MOTION_ENERGY_EMA_ALPHA,
  MOTION_ENERGY_DANCING,
  MOTION_ENERGY_FROZEN,
} from '../motionEnergy'

describe('motionEnergy', () => {
  it('rawMotionEnergy is ΣΔp/(L·dt)', () => {
    const a = [{ x: 0, y: 0 }, { x: 0, y: 0 }]
    const b = [{ x: 0.1, y: 0 }, { x: 0.1, y: 0 }]
    expect(rawMotionEnergy(b, a, 1, 0.1)).toBeCloseTo(2)
  })

  it('EMA blends with alpha 0.3', () => {
    let s = createMotionEnergyState()
    const pose = standingPose()
    const L = 0.25
    s = updateMotionEnergy(s, pose, L, 0).state
    const moved = pose.map((p) => ({ ...p, x: p.x + 0.05, y: p.y + 0.05 }))
    const r = updateMotionEnergy(s, moved, L, 100)
    expect(r.output.energy).toBeGreaterThan(0)
    expect(MOTION_ENERGY_EMA_ALPHA).toBe(0.3)
  })

  it('frozen when energy low', () => {
    const s = createMotionEnergyState()
    const r = updateMotionEnergy(s, null, 0.25, 0)
    expect(r.output.frozen).toBe(true)
    expect(r.output.dancing).toBe(false)
  })

  it('dancing when energy high', () => {
    let s = createMotionEnergyState()
    s = { ...s, energy: MOTION_ENERGY_DANCING + 0.1 }
    const r = updateMotionEnergy(s, null, 0.25, 0)
    expect(r.output.dancing).toBe(true)
  })

  it.each([16, 33, 50, 100] as const)('handles dt=%sms', (dt) => {
    let s = createMotionEnergyState()
    const pose = standingPose()
    s = updateMotionEnergy(s, pose, 0.25, 0).state
    const moved = pose.map((p) => ({ ...p, y: p.y + 0.02 }))
    const r = updateMotionEnergy(s, moved, 0.25, dt)
    expect(Number.isFinite(r.output.energy)).toBe(true)
  })

  it('property: energy is non-negative', () => {
    fc.assert(
      fc.property(
        fc.array(fc.double({ min: -0.05, max: 0.05, noNaN: true }), {
          minLength: 2,
          maxLength: 12,
        }),
        (deltas) => {
          let s = createMotionEnergyState()
          let pose = standingPose()
          s = updateMotionEnergy(s, pose, 0.25, 0).state
          for (let i = 0; i < deltas.length; i++) {
            pose = pose.map((p) => ({ ...p, y: p.y + deltas[i]! }))
            s = updateMotionEnergy(s, pose, 0.25, (i + 1) * 40).state
          }
          return s.energy >= 0
        },
      ),
    )
  })

  it('exports frozen/dancing thresholds', () => {
    expect(MOTION_ENERGY_FROZEN).toBe(0.2)
    expect(MOTION_ENERGY_DANCING).toBe(1.2)
  })
})
