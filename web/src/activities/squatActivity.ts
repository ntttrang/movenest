import type { Activity, Score } from '@movenest/shared'
import { PLAYER_COLORS } from '../pose/drawSkeleton'
import {
  createSquatCounterState,
  updateSquatCounter,
  type SquatCounterState,
} from '../logic/squatCounter'
import type { ActivityModule, LandmarkLike } from './types'

export interface SquatActivityState {
  players: SquatCounterState[]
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
    }
  },
  step(state, poses, nowMs) {
    const n = Math.max(state.players.length, poses.length, 1)
    const players: SquatCounterState[] = []
    for (let i = 0; i < n; i++) {
      const prev = state.players[i] ?? createSquatCounterState()
      players.push(updateSquatCounter(prev, (poses[i] as LandmarkLike[] | undefined) ?? null, nowMs))
    }
    return { players }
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
      detail: p.smoothedAngle === null ? undefined : `${Math.round(p.smoothedAngle)}° knee`,
      color: PLAYER_COLORS[i % PLAYER_COLORS.length] ?? PLAYER_COLORS[0],
    }))
  },
}

export function ensureSquatPlayers(
  state: SquatActivityState,
  count: number,
): SquatActivityState {
  if (state.players.length >= count) return state
  const players = [...state.players]
  while (players.length < count) players.push(createSquatCounterState())
  return { players }
}

export type { Activity }
