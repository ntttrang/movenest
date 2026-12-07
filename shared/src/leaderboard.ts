import type { Activity, Score, SessionResult } from './domain.js'
import type { PlayerId } from './ids.js'
import { saigonWeekStartMs } from './time.js'

export type LeaderboardPeriod = 'week' | 'all'

export interface LeaderboardEntry {
  rank: number
  playerId: PlayerId
  value: number
  sessions: number
}

function scoreValue(score: Score): number {
  switch (score.kind) {
    case 'reps':
      return score.reps
    case 'points':
      return score.points
    case 'hold':
      return score.bestHoldMs
  }
}

/** Reps and points add up over the period; a yoga hold keeps the personal best. */
const COMBINE: Record<Score['kind'], (total: number, next: number) => number> = {
  reps: (total, next) => total + next,
  points: (total, next) => total + next,
  hold: Math.max,
}

function sameActivity(a: Activity, b: Activity): boolean {
  if (a.kind === 'yoga' && b.kind === 'yoga') return a.pose === b.pose
  return a.kind === b.kind
}

/**
 * Ranks players for one activity. 'week' starts Monday 00:00 Asia/Saigon.
 * Tied players share a rank and the next rank is skipped (1, 1, 3).
 */
export function rankPlayers(
  sessions: SessionResult[],
  activity: Activity,
  period: LeaderboardPeriod,
  nowMs: number,
): LeaderboardEntry[] {
  const fromMs = period === 'week' ? saigonWeekStartMs(nowMs) : -Infinity
  const totals = new Map<PlayerId, { value: number; sessions: number }>()
  for (const s of sessions) {
    if (!sameActivity(s.activity, activity)) continue
    if (Date.parse(s.startedAt) < fromMs) continue
    const value = scoreValue(s.score)
    const prev = totals.get(s.playerId)
    totals.set(
      s.playerId,
      prev
        ? { value: COMBINE[s.score.kind](prev.value, value), sessions: prev.sessions + 1 }
        : { value, sessions: 1 },
    )
  }
  const sorted = [...totals.entries()]
    .map(([playerId, t]) => ({ playerId, ...t }))
    .sort((a, b) => b.value - a.value || a.playerId.localeCompare(b.playerId))
  return sorted.map((entry) => ({
    rank: 1 + sorted.filter((other) => other.value > entry.value).length,
    ...entry,
  }))
}
