import type { Score } from '@movenest/shared'
import { PLAYER_COLORS } from '../pose/drawSkeleton'
import type { ActivityModule, LandmarkLike } from './types'

const NOSE = 0
const LEFT_HIP = 23
const RIGHT_HIP = 24
const ROUND_MS = 45_000

export type ObstacleKind = 'high' | 'low'

export interface Obstacle {
  x: number
  kind: ObstacleKind
  bornAt: number
}

export interface DodgePlayerState {
  baselineNoseY: number | null
  baselineHipY: number | null
  samples: number
  cleared: number
  hits: number
  points: number
}

export interface DodgeState {
  startedAt: number
  endsAt: number
  calibratingUntil: number
  players: DodgePlayerState[]
  obstacles: Obstacle[]
  nextSpawnAt: number
  lastTs: number | null
  nowMs: number
}

function midHip(pose: LandmarkLike[]): number | null {
  const l = pose[LEFT_HIP]
  const r = pose[RIGHT_HIP]
  if (!l || !r) return null
  if ((l.visibility ?? 1) < 0.4 || (r.visibility ?? 1) < 0.4) return null
  return (l.y + r.y) / 2
}

export function detectDuckJump(
  pose: LandmarkLike[],
  baselineNoseY: number,
  baselineHipY: number,
): 'duck' | 'jump' | null {
  const nose = pose[NOSE]
  const hip = midHip(pose)
  if (!nose || hip === null) return null
  if (nose.y > baselineNoseY + 0.08) return 'duck'
  if (hip < baselineHipY - 0.06) return 'jump'
  return null
}

export const dodgeActivity: ActivityModule<DodgeState> = {
  id: 'dodge',
  label: 'Duck & Jump',
  activityFor: () => ({ kind: 'dodge' }),
  init(playerCount, nowMs) {
    const n = Math.max(1, Math.min(2, playerCount))
    return {
      startedAt: nowMs,
      endsAt: nowMs + ROUND_MS,
      calibratingUntil: nowMs + 2500,
      nextSpawnAt: nowMs + 3000,
      lastTs: null,
      nowMs,
      obstacles: [],
      players: Array.from({ length: n }, () => ({
        baselineNoseY: null,
        baselineHipY: null,
        samples: 0,
        cleared: 0,
        hits: 0,
        points: 0,
      })),
    }
  },
  step(state, poses, nowMs) {
    if (nowMs >= state.endsAt) return { ...state, nowMs }
    const players = state.players.map((p) => ({ ...p }))
    let obstacles = [...state.obstacles]
    let nextSpawnAt = state.nextSpawnAt

    // Calibrate baselines while standing still.
    if (nowMs < state.calibratingUntil) {
      for (let i = 0; i < players.length; i++) {
        const pose = poses[i]
        if (!pose) continue
        const nose = pose[NOSE]
        const hip = midHip(pose)
        if (!nose || hip === null) continue
        const p = players[i]!
        const n = p.samples + 1
        p.baselineNoseY =
          p.baselineNoseY === null ? nose.y : (p.baselineNoseY * p.samples + nose.y) / n
        p.baselineHipY =
          p.baselineHipY === null ? hip : (p.baselineHipY * p.samples + hip) / n
        p.samples = n
      }
      return { ...state, players, lastTs: nowMs, nowMs }
    }

    const dt = state.lastTs === null ? 16 : Math.min(50, nowMs - state.lastTs)
    // Move obstacles left across the frame.
    obstacles = obstacles
      .map((o) => ({ ...o, x: o.x - dt * 0.00035 }))
      .filter((o) => o.x > -0.1)

    // Collision / clear near player x≈0.5 (mirrored center).
    const still: Obstacle[] = []
    for (const o of obstacles) {
      if (o.x > 0.42 && o.x < 0.58) {
        let clearedBySomeone = false
        for (let i = 0; i < players.length; i++) {
          const pose = poses[i]
          const p = players[i]!
          if (!pose || p.baselineNoseY === null || p.baselineHipY === null) continue
          const move = detectDuckJump(pose, p.baselineNoseY, p.baselineHipY)
          const ok =
            (o.kind === 'high' && move === 'duck') ||
            (o.kind === 'low' && move === 'jump')
          if (ok) {
            p.cleared += 1
            p.points += 10
            clearedBySomeone = true
          }
        }
        if (!clearedBySomeone) {
          for (const p of players) p.hits += 1
        } else {
          continue // obstacle consumed
        }
      }
      still.push(o)
    }
    obstacles = still

    if (nowMs >= nextSpawnAt) {
      const kind: ObstacleKind = Math.random() < 0.5 ? 'high' : 'low'
      obstacles.push({ x: 1.05, kind, bornAt: nowMs })
      nextSpawnAt = nowMs + 1600 - Math.min(700, (nowMs - state.startedAt) / 80)
    }

    return { ...state, players, obstacles, nextSpawnAt, lastTs: nowMs, nowMs }
  },
  result(state, playerIndex): Score | null {
    const p = state.players[playerIndex]
    if (!p || (p.points === 0 && p.hits === 0 && p.cleared === 0)) return null
    return {
      kind: 'points',
      points: p.points,
      hits: p.cleared,
      misses: p.hits,
    }
  },
  hud(state) {
    const calibrating = state.nowMs < state.calibratingUntil
    return state.players.map((p, i) => ({
      label: `Player ${i + 1}`,
      primary: String(p.points),
      cue: calibrating
        ? 'Stand still…'
        : state.nowMs >= state.endsAt
          ? 'Round over!'
          : 'Duck high · Jump low',
      detail: `${p.cleared} cleared · ${p.hits} hits`,
      color: PLAYER_COLORS[i % PLAYER_COLORS.length] ?? PLAYER_COLORS[0],
    }))
  },
  draw(ctx, state, width, height) {
    for (const o of state.obstacles) {
      ctx.fillStyle = o.kind === 'high' ? '#ff8c5a' : '#3dd6c6'
      const y = o.kind === 'high' ? height * 0.2 : height * 0.65
      const h = o.kind === 'high' ? height * 0.25 : height * 0.2
      ctx.fillRect(o.x * width - 18, y, 36, h)
    }
  },
  isComplete(state) {
    return state.nowMs >= state.endsAt
  },
}
