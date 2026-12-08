import { describe, expect, it } from 'vitest'
import { createFx, fxAliveCount, fxPoolSize, fxStep } from '../dumpling/fx'

describe('dumpling fx', () => {
  it('spawns 8–12 particles and a +10 floater on catch', () => {
    const fx = createFx(0)
    const rng = () => 0.5
    fxStep(
      fx,
      [{ type: 'fx', kind: 'catch', at: { x: 0.4, y: 0.5 }, delta: 10, combo: 1 }],
      16,
      rng,
    )
    const n = fxAliveCount(fx)
    expect(n).toBeGreaterThanOrEqual(8)
    expect(n).toBeLessThanOrEqual(12)
    expect(fx.floaters.some((f) => f.alive && f.text === '+10')).toBe(true)
    expect(fx.basketSquash).toBeGreaterThan(0)
  })

  it('kills the floater after 600 ms', () => {
    const fx = createFx(0)
    fxStep(fx, [{ type: 'fx', kind: 'catch', at: { x: 0.5, y: 0.5 }, delta: 10 }], 16, () => 0.4)
    fxStep(fx, [], 700, () => 0.4)
    expect(fx.floaters.every((f) => !f.alive)).toBe(true)
  })

  it('never exceeds the 128 particle pool', () => {
    const fx = createFx(0)
    for (let i = 0; i < 40; i++) {
      fxStep(fx, [{ type: 'fx', kind: 'catch', at: { x: 0.5, y: 0.5 }, delta: 10 }], 8, Math.random)
    }
    expect(fx.particles.length).toBe(fxPoolSize())
    expect(fxAliveCount(fx)).toBeLessThanOrEqual(128)
  })
})
