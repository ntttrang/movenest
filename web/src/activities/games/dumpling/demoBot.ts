import { standingPose, type LandmarkPoint } from '@movenest/shared'
import type { ScheduledDrop } from '../../party/kit/schedule'
import { laneX } from '../../party/kit/schedule'

export interface BotDropView {
  kind: ScheduledDrop['kind']
  localX: number
  tMs: number
  /** Current falling y, or projected landing. */
  y: number
  resolved?: boolean
}

export interface BotState {
  drops: readonly BotDropView[]
  /** Play-clock ms. */
  tMs: number
}

const REACTION_MS = 180
const MISS_CHANCE = 0.22
const Y0 = -0.18
const VY = 0.48
const LAND_Y = 0.62

/** Time (play clock) when a drop crosses the basket line. */
export function landingTime(drop: { tMs: number }): number {
  return drop.tMs + ((LAND_Y - Y0) / VY) * 1000
}

function mulberry(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * Scripted Kip skeleton: wrists ease toward the next good item's landing x,
 * dodge chilies, with ~180 ms reaction and ~15% miss chance.
 */
export function botPose(state: BotState, tMs: number, seed = 1): LandmarkPoint[] {
  const rng = mulberry((seed * 1009 + Math.floor(tMs / 500)) >>> 0)
  const pose = standingPose({ centerX: 0.5 })
  const upcoming = state.drops
    .filter((d) => !d.resolved && landingTime(d) >= tMs - 200)
    .sort((a, b) => landingTime(a) - landingTime(b))

  let targetX = 0.5
  const next = upcoming[0]
  if (next) {
    const landAt = landingTime(next)
    const reactAt = landAt - REACTION_MS - 400
    if (tMs >= reactAt) {
      const landX = laneX(0, next.localX)
      if (next.kind === 'bad') {
        // Dodge: shift away
        targetX = landX < 0.5 ? Math.min(0.78, landX + 0.22) : Math.max(0.22, landX - 0.22)
      } else {
        const miss = rng() < MISS_CHANCE
        targetX = miss ? landX + (rng() > 0.5 ? 0.18 : -0.18) : landX
      }
    }
  }

  // Ease current wrists toward target (read from previous pose mid as approx)
  const y = 0.62
  const half = 0.07
  pose[15] = { x: targetX - half, y, visibility: 1 }
  pose[16] = { x: targetX + half, y, visibility: 1 }
  // Soft idle sway
  const sway = Math.sin(tMs / 400) * 0.005
  pose[15]!.x += sway
  pose[16]!.x += sway
  return pose
}

/** Catch rate helper for tests — simulate bot vs schedule. */
export function simulateBotCatchRate(
  drops: readonly ScheduledDrop[],
  seed: number,
  stepMs = 50,
): { caught: number; good: number } {
  const good = drops.filter((d) => d.kind === 'good' || d.kind === 'gold')
  let caught = 0
  const resolved = new Set<number>()
  for (let t = 0; t < 36_000; t += stepMs) {
    const views: BotDropView[] = drops.map((d) => ({
      kind: d.kind,
      localX: d.localX,
      tMs: d.tMs,
      y: Y0 + VY * Math.max(0, (t - d.tMs) / 1000),
      resolved: resolved.has(d.id),
    }))
    const pose = botPose({ drops: views, tMs: t }, t, seed)
    const mid = ((pose[15]?.x ?? 0.5) + (pose[16]?.x ?? 0.5)) / 2
    for (const d of drops) {
      if (resolved.has(d.id)) continue
      if (d.kind === 'bad') continue
      const land = landingTime(d)
      if (t >= land && t < land + stepMs) {
        const x = laneX(0, d.localX)
        if (Math.abs(mid - x) < 0.12) {
          caught += 1
          resolved.add(d.id)
        } else {
          resolved.add(d.id)
        }
      }
    }
  }
  return { caught, good: good.length }
}
