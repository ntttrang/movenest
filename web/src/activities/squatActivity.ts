import type { Activity, Score } from '@movenest/shared'
import {
  drawProgressGauge,
  drawRuleLine,
  fillUnmirroredText,
} from '../engine/draw'
import { checkFraming, poseMetrics } from '../engine/landmarks'
import { PLAYER_COLORS } from '../pose/drawSkeleton'
import {
  createSquatCounterState,
  DEFAULT_SQUAT_CONFIG,
  updateSquatCounter,
  type SquatCounterState,
} from '../logic/squatCounter'
import type { ActivityModule, LandmarkLike } from './types'

/** Hip drop (torso lengths) the counter needs; the on-canvas rule line and gauge use the same value. */
export const SQUAT_RULE_DEPTH_TORSOS = DEFAULT_SQUAT_CONFIG.downDepthTorsos

export interface SquatActivityState {
  players: SquatCounterState[]
  /** Latest poses for overlay drawing. */
  lastPoses: LandmarkLike[][]
}

export const squatActivity: ActivityModule<SquatActivityState> = {
  id: 'squat',
  label: 'Squats',
  activityFor: () => ({ kind: 'squat' }),
  init(playerCount) {
    return {
      players: Array.from({ length: Math.max(1, playerCount) }, () =>
        createSquatCounterState(),
      ),
      lastPoses: [],
    }
  },
  step(state, poses, nowMs) {
    const n = Math.max(state.players.length, poses.length, 1)
    const players: SquatCounterState[] = []
    for (let i = 0; i < n; i++) {
      const prev = state.players[i] ?? createSquatCounterState()
      players.push(
        updateSquatCounter(
          prev,
          (poses[i] as LandmarkLike[] | undefined) ?? null,
          nowMs,
        ),
      )
    }
    return { players, lastPoses: poses }
  },
  result(state, playerIndex): Score | null {
    const reps = state.players[playerIndex]?.reps ?? 0
    if (reps <= 0) return null
    return { kind: 'reps', reps }
  },
  hud(state) {
    return state.players.map((p, i) => ({
      label: `Player ${i + 1}`,
      primary: String(p.reps),
      cue:
        p.cue === 'go_lower'
          ? 'Go lower'
          : p.cue === 'good_rep'
            ? 'Good rep!'
            : p.cue === 'ready'
              ? 'Ready'
              : '',
      detail:
        p.depthTorsos !== null
          ? `Depth ${p.depthTorsos.toFixed(2)}L`
          : p.smoothedAngle === null
            ? undefined
            : `${Math.round(p.smoothedAngle)}° knee`,
      color: PLAYER_COLORS[i % PLAYER_COLORS.length] ?? PLAYER_COLORS[0],
    }))
  },
  draw(ctx, state, width, height) {
    for (let i = 0; i < state.players.length; i++) {
      const p = state.players[i]!
      const pose = state.lastPoses[i]
      const color = PLAYER_COLORS[i % PLAYER_COLORS.length] ?? '#3dd6c6'
      if (!pose) continue

      const framing = checkFraming(pose)
      if (framing.message && !framing.ok) {
        // Banner drawn once by main when any player fails; per-player skip here.
      }

      const m = poseMetrics(pose)
      if (p.baselineHipY !== null && m.torsoLength) {
        const targetY = p.baselineHipY + SQUAT_RULE_DEPTH_TORSOS * m.torsoLength
        drawRuleLine(ctx, targetY * height, width, color, {
          dash: [14, 10],
          alpha: 0.7,
        })
        ctx.fillStyle = color
        ctx.font = `700 ${Math.round(height * 0.032)}px Nunito, system-ui, sans-serif`
        fillUnmirroredText(
          ctx,
          width,
          'Squat to this line',
          width * 0.22,
          targetY * height - 12,
        )
      }

      const depth01 =
        p.depthTorsos === null ? 0 : Math.min(1, Math.max(0, p.depthTorsos / SQUAT_RULE_DEPTH_TORSOS))
      const gaugeX = 0.08 + i * 0.06
      drawProgressGauge(ctx, gaugeX, depth01, width, height, color)
    }
  },
}

export function ensureSquatPlayers(
  state: SquatActivityState,
  count: number,
): SquatActivityState {
  if (state.players.length >= count) return state
  const players = [...state.players]
  while (players.length < count) players.push(createSquatCounterState())
  return { ...state, players }
}

export type { Activity }
