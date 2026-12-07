import type { Score } from '@movenest/shared'
import { PLAYER_COLORS } from '../pose/drawSkeleton'
import type { ActivityModule, LandmarkLike } from './types'

const ROUND_MS = 60_000
const LEFT_WRIST = 15
const RIGHT_WRIST = 16

export interface TargetDisk {
  x: number
  y: number
  r: number
  playerIndex: number
  bornAt: number
  ttlMs: number
}

export interface TargetsState {
  startedAt: number
  endsAt: number
  hits: number[]
  misses: number[]
  points: number[]
  targets: TargetDisk[]
  nextSpawnAt: number
  playerCount: number
  nowMs: number
}

function wristPoints(pose: LandmarkLike[] | undefined): Array<{ x: number; y: number }> {
  if (!pose) return []
  const out: Array<{ x: number; y: number }> = []
  for (const idx of [LEFT_WRIST, RIGHT_WRIST]) {
    const lm = pose[idx]
    if (lm && (lm.visibility ?? 1) >= 0.4) out.push({ x: lm.x, y: lm.y })
  }
  return out
}

function spawnInterval(elapsedMs: number): number {
  // Speeds up from 1.4s → 0.55s over the minute.
  const t = Math.min(1, elapsedMs / ROUND_MS)
  return 1400 - t * 850
}

function spawnTarget(nowMs: number, playerIndex: number, seed: number): TargetDisk {
  // Prefer the player's side of the frame; keep targets in the upper/mid body zone.
  const sideBias = playerIndex === 0 ? 0.28 : 0.72
  const x = Math.min(0.9, Math.max(0.1, sideBias + (seed % 7) * 0.03 - 0.09))
  const y = 0.25 + ((seed * 17) % 40) / 100
  return {
    x,
    y,
    r: 0.055,
    playerIndex,
    bornAt: nowMs,
    ttlMs: 2200 - Math.min(900, (seed % 10) * 40),
  }
}

export const targetsActivity: ActivityModule<TargetsState> = {
  id: 'targets',
  label: 'Touch Targets',
  activityFor: () => ({ kind: 'targets' }),
  init(playerCount, nowMs) {
    const n = Math.max(1, Math.min(2, playerCount))
    return {
      startedAt: nowMs,
      endsAt: nowMs + ROUND_MS,
      hits: Array.from({ length: n }, () => 0),
      misses: Array.from({ length: n }, () => 0),
      points: Array.from({ length: n }, () => 0),
      targets: [],
      nextSpawnAt: nowMs + 400,
      playerCount: n,
      nowMs,
    }
  },
  step(state, poses, nowMs) {
    if (nowMs >= state.endsAt) return { ...state, nowMs }
    const elapsed = nowMs - state.startedAt
    let { targets, nextSpawnAt } = state
    const hits = [...state.hits]
    const misses = [...state.misses]
    const points = [...state.points]
    const n = Math.max(state.playerCount, Math.min(2, poses.length || state.playerCount))

    // Expire missed targets.
    const kept: TargetDisk[] = []
    for (const t of targets) {
      if (nowMs - t.bornAt > t.ttlMs) {
        misses[t.playerIndex] = (misses[t.playerIndex] ?? 0) + 1
      } else {
        kept.push(t)
      }
    }
    targets = kept

    // Hits: wrist inside disk (normalized coords; stage is mirrored so x matches video).
    const remaining: TargetDisk[] = []
    for (const t of targets) {
      const wrists = wristPoints(poses[t.playerIndex])
      const hit = wrists.some((w) => {
        const dx = w.x - t.x
        const dy = w.y - t.y
        return Math.hypot(dx, dy) <= t.r
      })
      if (hit) {
        hits[t.playerIndex] = (hits[t.playerIndex] ?? 0) + 1
        points[t.playerIndex] = (points[t.playerIndex] ?? 0) + 10
      } else {
        remaining.push(t)
      }
    }
    targets = remaining

    while (nowMs >= nextSpawnAt && targets.length < n * 2) {
      const playerIndex = targets.length % n
      targets = [
        ...targets,
        spawnTarget(nowMs, playerIndex, Math.floor(nowMs + targets.length * 13)),
      ]
      nextSpawnAt += spawnInterval(elapsed)
    }

    return {
      ...state,
      playerCount: n,
      hits,
      misses,
      points,
      targets,
      nextSpawnAt,
      nowMs,
    }
  },
  result(state, playerIndex): Score | null {
    const points = state.points[playerIndex] ?? 0
    const hits = state.hits[playerIndex] ?? 0
    const misses = state.misses[playerIndex] ?? 0
    if (points === 0 && hits === 0 && misses === 0) return null
    return { kind: 'points', points, hits, misses }
  },
  hud(state) {
    const secondsLeft = Math.max(0, Math.ceil((state.endsAt - state.nowMs) / 1000))
    return state.points.map((pts, i) => ({
      label: `Player ${i + 1}`,
      primary: String(pts),
      cue: state.nowMs >= state.endsAt ? 'Round over!' : 'Touch the orbs!',
      detail: `${state.hits[i] ?? 0} hits · ${state.misses[i] ?? 0} misses${secondsLeft ? ` · ${secondsLeft}s` : ''}`,
      color: PLAYER_COLORS[i % PLAYER_COLORS.length] ?? PLAYER_COLORS[0],
    }))
  },
  draw(ctx, state, width, height) {
    for (const t of state.targets) {
      const color = PLAYER_COLORS[t.playerIndex % PLAYER_COLORS.length] ?? '#3dd6c6'
      const age = Math.min(1, (state.nowMs - t.bornAt) / t.ttlMs)
      ctx.beginPath()
      ctx.fillStyle = color
      ctx.globalAlpha = 0.85 - age * 0.4
      ctx.arc(t.x * width, t.y * height, t.r * width, 0, Math.PI * 2)
      ctx.fill()
      ctx.globalAlpha = 1
      ctx.lineWidth = 3
      ctx.strokeStyle = '#fff'
      ctx.stroke()
    }
  },
  isComplete(state) {
    return state.nowMs >= state.endsAt
  },
}

/** Deterministic hit test helper for unit tests (normalized space). */
export function wristHitsTarget(
  wrist: { x: number; y: number },
  target: { x: number; y: number; r: number },
): boolean {
  return Math.hypot(wrist.x - target.x, wrist.y - target.y) <= target.r
}
