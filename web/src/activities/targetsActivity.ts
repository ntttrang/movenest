import type { Score } from '@movenest/shared'
import { fillUnmirroredText } from '../engine/draw'
import { mulberry32 } from '../engine/motion'
import { PLAYER_COLORS } from '../pose/drawSkeleton'
import type { ActivityModule, LandmarkLike } from './types'

const ROUND_MS = 60_000
const LEFT_WRIST = 15
const RIGHT_WRIST = 16
/** Match the 16:9 stage so drawn circles and hit tests agree. */
export const TARGETS_ASPECT = 16 / 9

export interface TargetDisk {
  x: number
  y: number
  /** Radius in normalized X (circle in pixel space uses r * width). */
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
  aspect: number
  bursts: Array<{ x: number; y: number; until: number; color: string }>
  rng: () => number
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
  const t = Math.min(1, elapsedMs / ROUND_MS)
  return 1400 - t * 850
}

function spawnTarget(
  nowMs: number,
  playerIndex: number,
  playerCount: number,
  rng: () => number,
): TargetDisk {
  let x: number
  if (playerCount <= 1) {
    x = 0.12 + rng() * 0.76
  } else {
    const sideBias = playerIndex === 0 ? 0.28 : 0.72
    x = Math.min(0.9, Math.max(0.1, sideBias + (rng() - 0.5) * 0.22))
  }
  const y = 0.22 + rng() * 0.4
  return {
    x,
    y,
    r: 0.055,
    playerIndex,
    bornAt: nowMs,
    ttlMs: 2200 - Math.floor(rng() * 900),
  }
}

function ensureScoreArrays(state: TargetsState, n: number): {
  hits: number[]
  misses: number[]
  points: number[]
} {
  const hits = [...state.hits]
  const misses = [...state.misses]
  const points = [...state.points]
  while (hits.length < n) hits.push(0)
  while (misses.length < n) misses.push(0)
  while (points.length < n) points.push(0)
  return { hits, misses, points }
}

/** Pixel-correct circle test for a 16:9 (or given) stage. */
export function wristHitsTarget(
  wrist: { x: number; y: number },
  target: { x: number; y: number; r: number },
  aspect: number = TARGETS_ASPECT,
): boolean {
  const dx = wrist.x - target.x
  const dy = (wrist.y - target.y) / aspect
  return Math.hypot(dx, dy) <= target.r
}

export const targetsActivity: ActivityModule<TargetsState> = {
  id: 'targets',
  label: 'Touch Targets',
  activityFor: () => ({ kind: 'targets' }),
  init(playerCount, nowMs) {
    const n = Math.max(1, Math.min(2, playerCount))
    const seed = Math.floor(nowMs) ^ 0x7a12e7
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
      aspect: TARGETS_ASPECT,
      bursts: [],
      rng: mulberry32(seed),
    }
  },
  step(state, poses, nowMs) {
    if (nowMs >= state.endsAt) return { ...state, nowMs }
    const elapsed = nowMs - state.startedAt
    let { targets, nextSpawnAt } = state
    const n = Math.max(state.playerCount, Math.min(2, poses.length || state.playerCount))
    const { hits, misses, points } = ensureScoreArrays(state, n)
    const bursts = state.bursts.filter((b) => b.until > nowMs)
    const rng = state.rng

    const kept: TargetDisk[] = []
    for (const t of targets) {
      if (nowMs - t.bornAt > t.ttlMs) {
        misses[t.playerIndex] = (misses[t.playerIndex] ?? 0) + 1
      } else {
        kept.push(t)
      }
    }
    targets = kept

    const remaining: TargetDisk[] = []
    for (const t of targets) {
      const wrists = wristPoints(poses[t.playerIndex])
      const hit = wrists.some((w) => wristHitsTarget(w, t, state.aspect))
      if (hit) {
        hits[t.playerIndex] = (hits[t.playerIndex] ?? 0) + 1
        points[t.playerIndex] = (points[t.playerIndex] ?? 0) + 10
        const color = PLAYER_COLORS[t.playerIndex % PLAYER_COLORS.length] ?? '#3dd6c6'
        bursts.push({ x: t.x, y: t.y, until: nowMs + 280, color })
      } else {
        remaining.push(t)
      }
    }
    targets = remaining

    while (nowMs >= nextSpawnAt && targets.length < n * 2) {
      // Fair spawn: prefer the player with the fewest live targets.
      const liveCounts = Array.from({ length: n }, () => 0)
      for (const t of targets) liveCounts[t.playerIndex] = (liveCounts[t.playerIndex] ?? 0) + 1
      let playerIndex = 0
      let best = Infinity
      for (let i = 0; i < n; i++) {
        const c = liveCounts[i] ?? 0
        if (c < best) {
          best = c
          playerIndex = i
        }
      }
      targets = [...targets, spawnTarget(nowMs, playerIndex, n, rng)]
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
      bursts,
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
      const cx = t.x * width
      const cy = t.y * height
      const radius = t.r * width
      ctx.beginPath()
      ctx.fillStyle = color
      ctx.globalAlpha = 0.85 - age * 0.4
      ctx.arc(cx, cy, radius, 0, Math.PI * 2)
      ctx.fill()
      ctx.globalAlpha = 1
      ctx.lineWidth = 3
      ctx.strokeStyle = '#fff'
      ctx.stroke()
      // TTL ring
      ctx.beginPath()
      ctx.strokeStyle = 'rgba(255,255,255,0.7)'
      ctx.lineWidth = 4
      ctx.arc(cx, cy, radius + 8, -Math.PI / 2, -Math.PI / 2 + (1 - age) * Math.PI * 2)
      ctx.stroke()
    }

    for (const b of state.bursts) {
      const life = Math.max(0, (b.until - state.nowMs) / 280)
      ctx.save()
      ctx.globalAlpha = life
      ctx.strokeStyle = b.color
      ctx.lineWidth = 4
      ctx.beginPath()
      ctx.arc(b.x * width, b.y * height, (0.055 * width) * (1.2 + (1 - life)), 0, Math.PI * 2)
      ctx.stroke()
      ctx.restore()
    }

    const secondsLeft = Math.max(0, Math.ceil((state.endsAt - state.nowMs) / 1000))
    if (state.nowMs < state.endsAt) {
      ctx.fillStyle = '#eef0ff'
      ctx.font = `800 ${Math.round(height * 0.05)}px Nunito, system-ui, sans-serif`
      fillUnmirroredText(ctx, width, `${secondsLeft}s`, width * 0.92, height * 0.1)
    }
  },
  isComplete(state) {
    return state.nowMs >= state.endsAt
  },
}
