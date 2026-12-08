import type { RendererLike } from '../engine/activity'
import type { Atlas } from '../assets/atlas'
import { toIso } from './renderer'
import type { Vec2 } from '../engine/types'

const POOL = 128

export type ParticlePreset = 'burst' | 'puff' | 'sparkle' | 'streak'

export interface Particle {
  alive: boolean
  x: number
  y: number
  vx: number
  vy: number
  life: number
  maxLife: number
  scale: number
  tint: string
  sprite: string
  add: boolean
}

export interface ParticleEmitter {
  particles: Particle[]
  seed: number
  /** Persisted mulberry32 state so successive emitPreset calls advance the stream. */
  rngState: number
}

const tintCache = new Map<string, CanvasImageSource>()

export function createEmitter(seed = 1): ParticleEmitter {
  return {
    seed,
    rngState: (seed >>> 0) + 0x6d2b79f5,
    particles: Array.from({ length: POOL }, () => ({
      alive: false,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      life: 0,
      maxLife: 1,
      scale: 1,
      tint: '#ffffff',
      sprite: 'sparkle',
      add: false,
    })),
  }
}

/** Deterministic RNG bound to the emitter (state advances across calls). */
export function emitterRng(emitter: ParticleEmitter): () => number {
  return () => {
    let t = (emitter.rngState |= 0)
    t = (t + 0x6d2b79f5) | 0
    emitter.rngState = t
    let r = Math.imul(t ^ (t >>> 15), 1 | t)
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r)
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296
  }
}

function spawn(emitter: ParticleEmitter, partial: Omit<Particle, 'alive'>): void {
  const slot = emitter.particles.find((p) => !p.alive)
  if (!slot) return
  Object.assign(slot, partial, { alive: true })
}

export function emitPreset(
  emitter: ParticleEmitter,
  preset: ParticlePreset,
  at: Vec2,
  opts?: { tint?: string; count?: number; rng?: () => number },
): void {
  const rng = opts?.rng ?? emitterRng(emitter)
  const tint = opts?.tint ?? '#ffe08a'
  const count = opts?.count ?? (preset === 'streak' ? 1 : 8)
  for (let i = 0; i < count; i++) {
    const a = rng() * Math.PI * 2
    const sp = preset === 'puff' ? 0.02 + rng() * 0.04 : 0.05 + rng() * 0.12
    const sprite =
      preset === 'puff' ? 'steam' : preset === 'streak' ? 'light' : preset === 'burst' ? 'star' : 'sparkle'
    spawn(emitter, {
      x: at.x,
      y: at.y,
      vx: Math.cos(a) * sp,
      vy: Math.sin(a) * sp - (preset === 'puff' ? 0.04 : 0.08),
      life: 280 + rng() * 320,
      maxLife: 500,
      scale: 0.55 + rng() * 0.55,
      tint,
      sprite,
      add: preset !== 'puff',
    })
  }
}

export function stepParticles(emitter: ParticleEmitter, dtMs: number): void {
  for (const p of emitter.particles) {
    if (!p.alive) continue
    p.life -= dtMs
    if (p.life <= 0) {
      p.alive = false
      continue
    }
    p.x += p.vx * (dtMs / 1000)
    p.y += p.vy * (dtMs / 1000)
    p.vy -= 0.04 * (dtMs / 1000)
  }
}

function tintedBitmap(src: CanvasImageSource, tint: string): CanvasImageSource {
  const key = `${tint}:${(src as HTMLImageElement).width ?? 0}x${(src as HTMLImageElement).height ?? 0}:${tint}`
  const hit = tintCache.get(key)
  if (hit) return hit
  const w = (src as ImageBitmap).width || 64
  const h = (src as ImageBitmap).height || 64
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const ctx = c.getContext('2d')
  if (!ctx) return src
  ctx.drawImage(src, 0, 0)
  ctx.globalCompositeOperation = 'source-in'
  ctx.fillStyle = tint
  ctx.fillRect(0, 0, w, h)
  tintCache.set(key, c)
  return c
}

export function drawParticles(
  emitter: ParticleEmitter,
  r: RendererLike,
  atlas: Atlas | null,
  aspect: number,
): void {
  for (const p of emitter.particles) {
    if (!p.alive) continue
    const at = toIso({ x: p.x, y: p.y }, aspect)
    const alpha = Math.max(0, p.life / p.maxLife)
    if (atlas && r.image && atlas.has(p.sprite)) {
      const bmp = tintedBitmap(atlas.bitmap(p.sprite), p.tint)
      r.image(bmp, at, { scale: p.scale * 0.55, alpha })
    } else {
      r.burst(at, p.sprite === 'steam' ? 'steam' : 'spark')
    }
  }
}

export function particlePoolSize(): number {
  return POOL
}

export function aliveParticleCount(emitter: ParticleEmitter): number {
  return emitter.particles.filter((p) => p.alive).length
}

export function clearTintCache(): void {
  tintCache.clear()
}
