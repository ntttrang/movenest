import type { SessionResult } from '@movenest/shared'
import { rankPlayers, type LeaderboardPeriod } from '@movenest/shared'
import type { SessionStore } from '../storage'

function formatActivity(s: SessionResult): string {
  if (s.activity.kind === 'yoga') return `yoga · ${s.activity.pose}`
  return s.activity.kind
}

function formatScore(s: SessionResult): string {
  switch (s.score.kind) {
    case 'reps':
      return `${s.score.reps} reps`
    case 'points':
      return `${s.score.points} pts (${s.score.hits} hits)`
    case 'hold':
      return `${(s.score.bestHoldMs / 1000).toFixed(1)}s · ${Math.round(s.score.avgAccuracy * 100)}%`
  }
}

function formatWhen(iso: string): string {
  try {
    return new Date(iso).toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    })
  } catch {
    return iso
  }
}

export async function renderHistory(
  container: HTMLElement,
  store: SessionStore,
): Promise<void> {
  const sessions = await store.list({ limit: 40 })
  if (sessions.length === 0) {
    container.innerHTML = `<p class="empty-note">No sessions yet. Play a round and hit Reset to save.</p>`
    return
  }
  container.innerHTML = `
    <ul class="history-list">
      ${sessions
        .map(
          (s) => `
        <li>
          <span class="history-when">${formatWhen(s.startedAt)}</span>
          <span class="history-player">${s.playerId}</span>
          <span class="history-activity">${formatActivity(s)}</span>
          <span class="history-score">${formatScore(s)}</span>
        </li>`,
        )
        .join('')}
    </ul>
  `
}

export async function renderLeaderboard(
  container: HTMLElement,
  store: SessionStore,
  period: LeaderboardPeriod,
  activityKind: 'squat' | 'targets' | 'yoga' | 'dodge' = 'squat',
): Promise<void> {
  const sessions = await store.list({ limit: 500 })
  const activity =
    activityKind === 'yoga'
      ? ({ kind: 'yoga', pose: 'warrior2' } as const)
      : ({ kind: activityKind } as const)
  const rows = rankPlayers(sessions, activity, period, Date.now())
  if (rows.length === 0) {
    container.innerHTML = `<p class="empty-note">No ${activityKind} scores for this period yet.</p>`
    return
  }
  container.innerHTML = `
    <ol class="leaderboard-list">
      ${rows
        .map(
          (r) => `
        <li>
          <span class="lb-rank">#${r.rank}</span>
          <span class="lb-player">${r.playerId}</span>
          <span class="lb-value">${Math.round(r.value)}</span>
          <span class="lb-sessions">${r.sessions} sessions</span>
        </li>`,
        )
        .join('')}
    </ol>
  `
}
