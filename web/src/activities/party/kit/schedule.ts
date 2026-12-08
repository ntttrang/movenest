import { mulberry32 } from '../../../engine/rng'

export type DropKind = 'good' | 'bad' | 'gold'

export interface ScheduledDrop {
  id: number
  tMs: number
  /** 0..1 inside the player's lane. */
  localX: number
  kind: DropKind
}

export interface ScheduleOpts {
  durationMs: number
  count: number
  badRatio?: number
  /** Chance a non-bad drop becomes a golden dumpling (default 0). */
  goldRatio?: number
  marginMs?: number
}

/** Seeded falling-item schedule. Same seed ⇒ same list (fairness). */
export function buildSchedule(seed: number, opts: ScheduleOpts): ScheduledDrop[] {
  const rng = mulberry32(seed >>> 0)
  const badRatio = opts.badRatio ?? 0.25
  const goldRatio = opts.goldRatio ?? 0
  const margin = opts.marginMs ?? 900
  const span = Math.max(1, opts.durationMs - margin * 2)
  const drops: ScheduledDrop[] = []
  for (let i = 0; i < opts.count; i++) {
    const slot = (i + 0.5) / opts.count
    const jitter = (rng() - 0.5) * 0.08
    const tMs = Math.round(margin + clamp01(slot + jitter) * span)
    const localX = clamp01(0.18 + rng() * 0.64)
    let kind: DropKind = rng() < badRatio ? 'bad' : 'good'
    if (kind === 'good' && goldRatio > 0 && rng() < goldRatio) kind = 'gold'
    drops.push({ id: i, tMs, localX, kind })
  }
  drops.sort((a, b) => a.tMs - b.tMs)
  return drops
}

/**
 * Split field: each player owns a lane. Slot 1 is the mirror of slot 0
 * so a shared localX schedule stays fair and visually mirrored.
 */
export function laneX(slot: 0 | 1, localX: number): number {
  const lane = 0.08 + clamp01(localX) * 0.34
  return slot === 0 ? lane : 1 - lane
}

function clamp01(n: number): number {
  if (n < 0) return 0
  if (n > 1) return 1
  return n
}
