import type { LandmarkLike } from '../logic/angles'
import { poseMetrics } from './landmarks'

export interface IdentityTracker {
  assign(poses: LandmarkLike[][]): Array<LandmarkLike[] | null>
  lock(poses: LandmarkLike[][]): void
  reset(): void
  readonly locked: boolean
  readonly slotCount: number
}

type Center = { x: number; y: number }

function centerOf(pose: LandmarkLike[]): Center {
  const m = poseMetrics(pose)
  if (m.midHip) return m.midHip
  if (m.midShoulder) return m.midShoulder
  return { x: m.torsoCenterX ?? 0.5, y: 0.5 }
}

function dist(a: Center, b: Center): number {
  return Math.hypot(a.x - b.x, a.y - b.y)
}

function cost(
  centers: Center[],
  anchors: Array<Center | null>,
  perm: number[],
): number {
  let total = 0
  for (let s = 0; s < perm.length; s++) {
    const a = anchors[s]
    const c = centers[perm[s]!]
    if (!a || !c) continue
    total += dist(c, a)
  }
  return total
}

/**
 * Left-to-right lock at round start, then min-travel bijection with hysteresis
 * (swap only if better by > 0.15 for 3 consecutive frames).
 */
export function createIdentityTracker(maxSlots = 2): IdentityTracker {
  let slotCount = 0
  let locked = false
  let lastCenters: Array<Center | null> = []
  let velocity: Center[] = []
  let pendingFlip = 0

  return {
    get locked() {
      return locked
    },
    get slotCount() {
      return slotCount
    },
    reset() {
      slotCount = 0
      locked = false
      lastCenters = []
      velocity = []
      pendingFlip = 0
    },
    lock(poses) {
      const sorted = [...poses].sort((a, b) => {
        const ax = poseMetrics(a).torsoCenterX ?? 0.5
        const bx = poseMetrics(b).torsoCenterX ?? 0.5
        return ax - bx
      })
      slotCount = Math.max(1, Math.min(maxSlots, sorted.length || 1))
      lastCenters = Array.from({ length: slotCount }, (_, i) =>
        sorted[i] ? centerOf(sorted[i]!) : null,
      )
      velocity = Array.from({ length: slotCount }, () => ({ x: 0, y: 0 }))
      locked = true
      pendingFlip = 0
    },
    assign(poses) {
      if (!locked) this.lock(poses)
      if (poses.length === 0) {
        return Array.from({ length: slotCount }, () => null)
      }

      while (slotCount < Math.min(maxSlots, Math.max(slotCount, poses.length))) {
        lastCenters.push(null)
        velocity.push({ x: 0, y: 0 })
        slotCount += 1
      }

      const centers = poses.map(centerOf)

      if (poses.length === 1) {
        const out: Array<LandmarkLike[] | null> = Array.from(
          { length: slotCount },
          () => null,
        )
        let bestSlot = 0
        let best = Infinity
        for (let s = 0; s < slotCount; s++) {
          const a = lastCenters[s]
          const d = a ? dist(centers[0]!, a) : Number.POSITIVE_INFINITY
          if (d < best) {
            best = d
            bestSlot = s
          }
        }
        out[bestSlot] = poses[0]!
        const prev = lastCenters[bestSlot]
        if (prev) {
          velocity[bestSlot] = {
            x: centers[0]!.x - prev.x,
            y: centers[0]!.y - prev.y,
          }
        }
        lastCenters[bestSlot] = centers[0]!
        return out
      }

      const anchors: Array<Center | null> = lastCenters.map((c, s) => {
        if (!c) return null
        const v = velocity[s] ?? { x: 0, y: 0 }
        return { x: c.x + v.x, y: c.y + v.y }
      })

      const keep = [0, 1]
      const swap = [1, 0]
      const cKeep = cost(centers, anchors, keep)
      const cSwap = cost(centers, anchors, swap)
      const best = cKeep <= cSwap ? keep : swap
      const bestC = Math.min(cKeep, cSwap)
      const altC = Math.max(cKeep, cSwap)

      // Stick to the previous frame's bijection style via lastCenters continuity.
      const contKeep = cost(centers, lastCenters, keep)
      const contSwap = cost(centers, lastCenters, swap)
      const continuous = contKeep <= contSwap ? keep : swap

      let perm: number[]
      if (best[0] !== continuous[0] && altC - bestC > 0.15) {
        // Predicted matching wants a flip vs continuity.
        pendingFlip += 1
        perm = pendingFlip >= 3 ? best : continuous
        if (pendingFlip >= 3) pendingFlip = 0
      } else {
        pendingFlip = 0
        perm = continuous
      }

      const out: Array<LandmarkLike[] | null> = Array.from(
        { length: slotCount },
        () => null,
      )
      for (let s = 0; s < Math.min(2, slotCount); s++) {
        const pi = perm[s]!
        out[s] = poses[pi] ?? null
        const next = centers[pi]
        if (next) {
          const prev = lastCenters[s]
          if (prev) {
            velocity[s] = { x: next.x - prev.x, y: next.y - prev.y }
          }
          lastCenters[s] = next
        }
      }
      return out
    },
  }
}

export function sortScreenLeftToRight(poses: LandmarkLike[][]): LandmarkLike[][] {
  return [...poses].sort((a, b) => {
    const ax = poseMetrics(a).torsoCenterX ?? 0.5
    const bx = poseMetrics(b).torsoCenterX ?? 0.5
    return ax - bx
  })
}
