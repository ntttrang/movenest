import type { Activity, SessionResult } from '@movenest/shared'

export interface LeaderboardRow {
  playerId: string
  points: number
  sessions: number
}

function scoreValue(session: SessionResult): number {
  switch (session.score.kind) {
    case 'reps':
      return session.score.reps
    case 'points':
      return session.score.points
    case 'hold':
      return Math.round(session.score.bestHoldMs / 1000)
    default:
      return 0
  }
}

function activityMatches(session: SessionResult, activity: Activity): boolean {
  if (session.activity.kind !== activity.kind) return false
  if (activity.kind === 'yoga' && session.activity.kind === 'yoga') {
    return session.activity.pose === activity.pose
  }
  return true
}

/** Pure ranking used by GET /leaderboard (Asia/Saigon week bounds applied by caller). */
export function rankPlayers(
  sessions: SessionResult[],
  activity: Activity,
  fromIso?: string,
  toIso?: string,
): LeaderboardRow[] {
  const filtered = sessions.filter((s) => {
    if (!activityMatches(s, activity)) return false
    if (fromIso && s.startedAt < fromIso) return false
    if (toIso && s.startedAt >= toIso) return false
    return true
  })

  const map = new Map<string, LeaderboardRow>()
  for (const s of filtered) {
    const row = map.get(s.playerId) ?? {
      playerId: s.playerId,
      points: 0,
      sessions: 0,
    }
    row.points += scoreValue(s)
    row.sessions += 1
    map.set(s.playerId, row)
  }

  return [...map.values()].sort((a, b) => {
    if (b.points !== a.points) return b.points - a.points
    return a.playerId.localeCompare(b.playerId)
  })
}
