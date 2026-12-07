import type { Score } from '@movenest/shared'
import {
  drawRuleLine,
  fillUnmirroredText,
} from '../engine/draw'
import { LM, poseMetrics, visible } from '../engine/landmarks'
import { mulberry32 } from '../engine/rng'
import { detectDuckJump } from '../motion/duckJump'
import { PLAYER_COLORS } from '../pose/drawSkeleton'
import type { ActivityModule, LandmarkLike } from './types'

const ROUND_MS = 45_000

export type ObstacleKind = 'high' | 'low'

export interface Obstacle {
  id: number
  x: number
  kind: ObstacleKind
  bornAt: number
  /** Once resolved (cleared or hit), leave the playfield. */
  resolved: boolean
  hitApplied: boolean
}

export interface DodgePlayerState {
  baselineNoseY: number | null
  baselineHipY: number | null
  samples: number
  cleared: number
  hits: number
  points: number
  lastFlash: 'clear' | 'hit' | null
  flashUntil: number
}

export interface DodgeState {
  startedAt: number
  endsAt: number
  calibratingUntil: number
  players: DodgePlayerState[]
  obstacles: Obstacle[]
  nextSpawnAt: number
  nextObstacleId: number
  lastTs: number | null
  nowMs: number
  seed: number
  rng: () => number
}

function emptyPlayer(): DodgePlayerState {
  return {
    baselineNoseY: null,
    baselineHipY: null,
    samples: 0,
    cleared: 0,
    hits: 0,
    points: 0,
    lastFlash: null,
    flashUntil: 0,
  }
}

function ensurePlayers(
  players: DodgePlayerState[],
  count: number,
): DodgePlayerState[] {
  const n = Math.max(1, Math.min(2, count))
  if (players.length >= n) return players.map((p) => ({ ...p }))
  const next = players.map((p) => ({ ...p }))
  while (next.length < n) next.push(emptyPlayer())
  return next
}

function playerX(pose: LandmarkLike[] | undefined): number {
  if (!pose) return 0.5
  return poseMetrics(pose).torsoCenterX ?? 0.5
}

export { detectDuckJump }

export const dodgeActivity: ActivityModule<DodgeState> = {
  id: 'dodge',
  label: 'Duck & Jump',
  activityFor: () => ({ kind: 'dodge' }),
  init(playerCount, nowMs) {
    const n = Math.max(1, Math.min(2, playerCount))
    const seed = Math.floor(nowMs) ^ 0xd0d6e
    return {
      startedAt: nowMs,
      endsAt: nowMs + ROUND_MS,
      calibratingUntil: nowMs + 2500,
      nextSpawnAt: nowMs + 3000,
      nextObstacleId: 1,
      lastTs: null,
      nowMs,
      obstacles: [],
      seed,
      rng: mulberry32(seed),
      players: Array.from({ length: n }, () => emptyPlayer()),
    }
  },
  step(state, poses, nowMs) {
    if (nowMs >= state.endsAt) return { ...state, nowMs }
    const players = ensurePlayers(state.players, Math.max(state.players.length, poses.length))
    let obstacles = state.obstacles.map((o) => ({ ...o }))
    let nextSpawnAt = state.nextSpawnAt
    let nextObstacleId = state.nextObstacleId
    let calibratingUntil = state.calibratingUntil
    const rng = state.rng

    // Extend calibration if nobody produced a baseline yet.
    if (nowMs < calibratingUntil || players.some((p) => p.samples < 5)) {
      if (nowMs >= calibratingUntil && players.every((p) => p.samples < 5)) {
        calibratingUntil = nowMs + 1500
      }
      if (nowMs < calibratingUntil) {
        for (let i = 0; i < players.length; i++) {
          const pose = poses[i]
          if (!pose) continue
          const nose = pose[LM.NOSE]
          const m = poseMetrics(pose)
          if (!visible(nose, 0.4) || !m.midHip) continue
          const p = players[i]!
          const n = p.samples + 1
          p.baselineNoseY =
            p.baselineNoseY === null ? nose.y : (p.baselineNoseY * p.samples + nose.y) / n
          p.baselineHipY =
            p.baselineHipY === null ? m.midHip.y : (p.baselineHipY * p.samples + m.midHip.y) / n
          p.samples = n
        }
        return {
          ...state,
          players,
          calibratingUntil,
          lastTs: nowMs,
          nowMs,
        }
      }
    }

    const dt = state.lastTs === null ? 16 : Math.min(50, nowMs - state.lastTs)
    obstacles = obstacles
      .map((o) => ({ ...o, x: o.x - dt * 0.00035 }))
      .filter((o) => o.x > -0.1)

    const still: Obstacle[] = []
    for (const o of obstacles) {
      if (o.resolved) {
        if (o.x > -0.05) still.push(o)
        continue
      }

      let clearedBySomeone = false
      for (let i = 0; i < players.length; i++) {
        const pose = poses[i]
        const p = players[i]!
        if (!pose || p.baselineNoseY === null || p.baselineHipY === null) continue
        const px = playerX(pose)
        // Collision band centered on this player's torso X.
        if (o.x < px - 0.08 || o.x > px + 0.08) continue
        const move = detectDuckJump(pose, p.baselineNoseY, p.baselineHipY)
        const ok =
          (o.kind === 'high' && move === 'duck') ||
          (o.kind === 'low' && move === 'jump')
        if (ok) {
          p.cleared += 1
          p.points += 10
          p.lastFlash = 'clear'
          p.flashUntil = nowMs + 280
          clearedBySomeone = true
        }
      }

      if (clearedBySomeone) {
        still.push({ ...o, resolved: true })
        continue
      }

      // Miss: apply one hit per player when the obstacle passes their X, once.
      let anyInBand = false
      for (let i = 0; i < players.length; i++) {
        const pose = poses[i]
        const px = playerX(pose)
        if (o.x >= px - 0.08 && o.x <= px + 0.08) anyInBand = true
      }
      if (anyInBand && !o.hitApplied) {
        for (const p of players) {
          p.hits += 1
          p.lastFlash = 'hit'
          p.flashUntil = nowMs + 280
        }
        still.push({ ...o, hitApplied: true, resolved: true })
        continue
      }

      still.push(o)
    }
    obstacles = still

    if (nowMs >= nextSpawnAt) {
      const kind: ObstacleKind = rng() < 0.5 ? 'high' : 'low'
      obstacles.push({
        id: nextObstacleId,
        x: 1.05,
        kind,
        bornAt: nowMs,
        resolved: false,
        hitApplied: false,
      })
      nextObstacleId += 1
      nextSpawnAt = nowMs + 1600 - Math.min(700, (nowMs - state.startedAt) / 80)
    }

    return {
      ...state,
      players,
      obstacles,
      nextSpawnAt,
      nextObstacleId,
      calibratingUntil,
      lastTs: nowMs,
      nowMs,
    }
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
    // Duck / jump clearance guides.
    drawRuleLine(ctx, height * 0.32, width, '#ff8c5a', { dash: [12, 10], alpha: 0.55 })
    drawRuleLine(ctx, height * 0.72, width, '#3dd6c6', { dash: [12, 10], alpha: 0.55 })
    ctx.fillStyle = '#ff8c5a'
    ctx.font = `700 ${Math.round(height * 0.035)}px Nunito, system-ui, sans-serif`
    fillUnmirroredText(ctx, width, 'DUCK under', width * 0.18, height * 0.28)
    ctx.fillStyle = '#3dd6c6'
    fillUnmirroredText(ctx, width, 'JUMP over', width * 0.18, height * 0.76)

    for (const o of state.obstacles) {
      if (o.resolved && o.hitApplied) {
        ctx.fillStyle = 'rgba(255,107,122,0.55)'
      } else if (o.resolved) {
        ctx.fillStyle = 'rgba(61,214,198,0.45)'
      } else {
        ctx.fillStyle = o.kind === 'high' ? '#ff8c5a' : '#3dd6c6'
      }
      const y = o.kind === 'high' ? height * 0.2 : height * 0.65
      const h = o.kind === 'high' ? height * 0.25 : height * 0.2
      ctx.fillRect(o.x * width - 18, y, 36, h)
    }

    for (let i = 0; i < state.players.length; i++) {
      const p = state.players[i]!
      if (p.flashUntil > state.nowMs && p.lastFlash) {
        ctx.save()
        ctx.globalAlpha = 0.25
        ctx.fillStyle = p.lastFlash === 'hit' ? '#ff6b7a' : '#3dd6c6'
        ctx.fillRect(0, 0, width, height)
        ctx.restore()
      }
    }
  },
  isComplete(state) {
    return state.nowMs >= state.endsAt
  },
}
