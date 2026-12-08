import type { ActivityEvent, RendererLike } from '../../../engine/activity'
import { toIso } from '../../../render/renderer'
import type { DumplingArt } from './art'

const POOL = 128
const FLOAT_MS = 600

export interface Particle {
  alive: boolean
  x: number
  y: number
  vx: number
  vy: number
  life: number
  maxLife: number
  kind: 'steam' | 'sparkle' | 'chili'
  scale: number
}

export interface Floater {
  alive: boolean
  x: number
  y: number
  text: string
  life: number
  color: string
}

export interface DumplingFx {
  particles: Particle[]
  floaters: Floater[]
  basketSquash: number
  baoMood: 'idle' | 'throw' | 'cheer' | 'oops'
  baoMoodUntil: number
  shake: number
  combo: number
  nowMs: number
}

export function createFx(nowMs = 0): DumplingFx {
  return {
    particles: Array.from({ length: POOL }, () => ({
      alive: false,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      life: 0,
      maxLife: 1,
      kind: 'steam',
      scale: 1,
    })),
    floaters: Array.from({ length: 16 }, () => ({
      alive: false,
      x: 0,
      y: 0,
      text: '',
      life: 0,
      color: '#ffc857',
    })),
    basketSquash: 0,
    baoMood: 'idle',
    baoMoodUntil: 0,
    shake: 0,
    combo: 0,
    nowMs,
  }
}

function spawnParticle(fx: DumplingFx, partial: Omit<Particle, 'alive'>): void {
  const slot = fx.particles.find((p) => !p.alive)
  if (!slot) return
  Object.assign(slot, partial, { alive: true })
}

function spawnFloater(fx: DumplingFx, x: number, y: number, text: string, color: string): void {
  const slot = fx.floaters.find((f) => !f.alive)
  if (!slot) return
  slot.alive = true
  slot.x = x
  slot.y = y
  slot.text = text
  slot.life = FLOAT_MS
  slot.color = color
}

function burst(
  fx: DumplingFx,
  x: number,
  y: number,
  kind: Particle['kind'],
  count: number,
  rng: () => number,
): void {
  for (let i = 0; i < count; i++) {
    const a = rng() * Math.PI * 2
    const sp = 0.05 + rng() * 0.12
    spawnParticle(fx, {
      x,
      y,
      vx: Math.cos(a) * sp,
      vy: Math.sin(a) * sp - 0.08,
      life: 280 + rng() * 320,
      maxLife: 500,
      kind,
      scale: 0.6 + rng() * 0.6,
    })
  }
}

export function fxStep(
  fx: DumplingFx,
  events: readonly ActivityEvent[],
  dtMs: number,
  rng: () => number = Math.random,
): DumplingFx {
  fx.nowMs += dtMs
  if (fx.basketSquash > 0) fx.basketSquash = Math.max(0, fx.basketSquash - dtMs)
  if (fx.shake > 0) fx.shake = Math.max(0, fx.shake - dtMs)
  if (fx.baoMood !== 'idle' && fx.nowMs >= fx.baoMoodUntil) fx.baoMood = 'idle'

  for (const e of events) {
    if (e.type === 'fx') {
      const at = e.at ?? { x: 0.5, y: 0.5 }
      if (e.kind === 'catch' || e.kind === 'gold') {
        const n = 8 + Math.floor(rng() * 5)
        burst(fx, at.x, at.y, 'steam', Math.ceil(n / 2), rng)
        burst(fx, at.x, at.y, 'sparkle', Math.floor(n / 2), rng)
        const delta = e.delta ?? (e.kind === 'gold' ? 30 : 10)
        spawnFloater(fx, at.x, at.y, `+${delta}`, e.kind === 'gold' ? '#ffc857' : '#fff1dc')
        fx.basketSquash = 120
        fx.baoMood = 'cheer'
        fx.baoMoodUntil = fx.nowMs + 600
        fx.combo = e.combo ?? fx.combo + 1
      } else if (e.kind === 'chili') {
        burst(fx, at.x, at.y, 'chili', 8, rng)
        fx.shake = 200
        fx.baoMood = 'oops'
        fx.baoMoodUntil = fx.nowMs + 700
        fx.combo = 0
      } else if (e.kind === 'miss') {
        spawnFloater(fx, at.x, at.y + 0.05, '…', '#a3a9c9')
        fx.combo = 0
      } else if (e.kind === 'spawn') {
        fx.baoMood = 'throw'
        fx.baoMoodUntil = fx.nowMs + 280
      }
    } else if (e.type === 'point' && (e.delta ?? 0) < 0) {
      fx.combo = 0
    }
  }

  for (const p of fx.particles) {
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
  for (const f of fx.floaters) {
    if (!f.alive) continue
    f.life -= dtMs
    if (f.life <= 0) {
      f.alive = false
      continue
    }
    f.y -= 0.12 * (dtMs / 1000)
  }
  return fx
}

export function fxDraw(fx: DumplingFx, r: RendererLike, art: DumplingArt | null, aspect: number): void {
  if (fx.shake > 0) r.shake?.(6, fx.shake)

  for (const p of fx.particles) {
    if (!p.alive) continue
    const at = toIso({ x: p.x, y: p.y }, aspect)
    const alpha = Math.max(0, p.life / p.maxLife)
    const id = p.kind === 'steam' ? 'steam' : p.kind === 'chili' ? 'chili-spark' : 'sparkle'
    if (art && r.image) {
      r.image(art[id], at, { scale: p.scale * 0.55, alpha })
    } else {
      r.burst(at, p.kind === 'chili' ? 'chili' : 'spark')
    }
  }
  for (const f of fx.floaters) {
    if (!f.alive) continue
    r.text(f.text, toIso({ x: f.x, y: f.y }, aspect), {
      size: 28,
      color: f.color,
    })
  }
}

export function fxAliveCount(fx: DumplingFx): number {
  return fx.particles.filter((p) => p.alive).length
}

export function fxPoolSize(): number {
  return POOL
}

export function basketScale(fx: DumplingFx): { sx: number; sy: number } {
  if (fx.basketSquash <= 0) return { sx: 1, sy: 1 }
  const t = fx.basketSquash / 120
  // ease-out-back-ish
  const squash = Math.sin(t * Math.PI)
  return { sx: 1 + 0.15 * squash, sy: 1 - 0.2 * squash }
}
