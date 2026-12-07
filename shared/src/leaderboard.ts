import { ACTIVITY_CATALOG, activityKey, type ActivityKey } from './catalog.js'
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
    case 'time':
      return score.ms
    case 'workout':
      return score.formScore
    case 'flow':
      return score.avgMatch
    case 'match':
      return score.stars
  }
}

const COMBINE_FNS = {
  sum: (total: number, next: number) => total + next,
  max: Math.max,
  min: Math.min,
} as const

function resolveKey(activity: Activity | ActivityKey): ActivityKey {
  return typeof activity === 'string' ? activity : activityKey(activity)
}

/**
 * Ranks players for one activity. 'week' starts Monday 00:00 Asia/Saigon.
 * Tied players share a rank and the next rank is skipped (1, 1, 3).
 * Aggregation uses the catalog entry's combine / better for the activity key.
 */
export function rankPlayers(
  sessions: SessionResult[],
  activity: Activity | ActivityKey,
  period: LeaderboardPeriod,
  nowMs: number,
): LeaderboardEntry[] {
  const key = resolveKey(activity)
  const catalog = ACTIVITY_CATALOG[key]
  const combine = COMBINE_FNS[catalog?.combine ?? 'sum']
  const lowerBetter = (catalog?.better ?? 'higher') === 'lower'
  const fromMs = period === 'week' ? saigonWeekStartMs(nowMs) : -Infinity
  const totals = new Map<PlayerId, { value: number; sessions: number }>()
  for (const s of sessions) {
    if (activityKey(s.activity) !== key) continue
    if (Date.parse(s.startedAt) < fromMs) continue
    const value = scoreValue(s.score)
    const prev = totals.get(s.playerId)
    totals.set(
      s.playerId,
      prev
        ? { value: combine(prev.value, value), sessions: prev.sessions + 1 }
        : { value, sessions: 1 },
    )
  }
  const sorted = [...totals.entries()]
    .map(([playerId, t]) => ({ playerId, ...t }))
    .sort((a, b) => {
      const byValue = lowerBetter ? a.value - b.value : b.value - a.value
      return byValue || a.playerId.localeCompare(b.playerId)
    })
  return sorted.map((entry) => ({
    rank:
      1 +
      sorted.filter((other) =>
        lowerBetter ? other.value < entry.value : other.value > entry.value,
      ).length,
    ...entry,
  }))
}
