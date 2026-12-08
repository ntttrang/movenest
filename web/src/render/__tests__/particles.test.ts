import { describe, expect, it } from 'vitest'
import {
  aliveParticleCount,
  createEmitter,
  emitPreset,
  emitterRng,
  particlePoolSize,
  stepParticles,
} from '../particles'

describe('particle emitter', () => {
  it('keeps a fixed pool size', () => {
    expect(particlePoolSize()).toBe(128)
    expect(createEmitter().particles).toHaveLength(128)
  })

  it('is deterministic under a fixed seed', () => {
    const a = createEmitter(42)
    const b = createEmitter(42)
    const ra = emitterRng(a)
    const rb = emitterRng(b)
    const seqA = Array.from({ length: 8 }, () => ra())
    const seqB = Array.from({ length: 8 }, () => rb())
    expect(seqA).toEqual(seqB)

    emitPreset(a, 'burst', { x: 0.5, y: 0.5 }, { rng: emitterRng(a), count: 6 })
    emitPreset(b, 'burst', { x: 0.5, y: 0.5 }, { rng: emitterRng(b), count: 6 })
    expect(aliveParticleCount(a)).toBe(aliveParticleCount(b))
    expect(a.particles.filter((p) => p.alive).map((p) => [p.x, p.y, p.vx])).toEqual(
      b.particles.filter((p) => p.alive).map((p) => [p.x, p.y, p.vx]),
    )
  })

  it('expires particles over time', () => {
    const e = createEmitter(7)
    emitPreset(e, 'sparkle', { x: 0.4, y: 0.4 }, { rng: emitterRng(e), count: 4 })
    expect(aliveParticleCount(e)).toBe(4)
    stepParticles(e, 10_000)
    expect(aliveParticleCount(e)).toBe(0)
  })
})
