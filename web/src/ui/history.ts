import {
  activityFromKey,
  activityKey,
  isActivityKey,
  type Activity,
  type ActivityKey,
  type SessionResult,
} from '@movenest/shared'
import { loadCatalog } from '../catalog/titles'
import { rankPlayers, type LeaderboardPeriod } from '@movenest/shared'
import type { SessionStore } from '../storage'
import type { RecordingStore } from '../storage/recordingStore'

function formatActivity(
  s: SessionResult,
  titles: Readonly<Record<string, { title: string } | undefined>>,
): string {
  const key = activityKey(s.activity)
  const title = titles[key]?.title
  if (title) return title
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
    case 'time':
      return `${(s.score.ms / 1000).toFixed(1)}s${s.score.finished ? '' : ' (DNF)'}`
    case 'workout':
      return `${s.score.blocksDone}/${s.score.blocksTotal} blocks · ${Math.round(s.score.formScore * 100)}%`
    case 'flow':
      return `${s.score.posesHeld}/${s.score.posesTotal} poses · ${Math.round(s.score.avgMatch * 100)}%`
    case 'match':
      return `${s.score.stars}★ · ${s.score.won ? 'win' : 'loss'}`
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

export interface HistoryRenderOptions {
  recordings?: RecordingStore
  onReplay?: (session: SessionResult) => void
}

export async function renderHistory(
  container: HTMLElement,
  store: SessionStore,
  opts: HistoryRenderOptions = {},
): Promise<void> {
  const sessions = await store.list({ limit: 40 })
  const titles = await loadCatalog()
  if (sessions.length === 0) {
    container.innerHTML = `<p class="empty-note">No sessions yet. Play a round and hit Reset to save.</p>`
    return
  }

  const replayable = new Set<string>()
  if (opts.recordings && opts.onReplay) {
    await Promise.all(
      sessions.map(async (s) => {
        // Cloud sessions advertise recordingKey; guest sessions need a local copy.
        if (s.recordingKey) {
          replayable.add(s.id)
          return
        }
        const local = await opts.recordings!.get(s.id)
        if (local) replayable.add(s.id)
      }),
    )
  }

  container.innerHTML = `
    <ul class="history-list">
      ${sessions
        .map((s) => {
          const canReplay = replayable.has(s.id)
          return `
        <li>
          <span class="history-when">${formatWhen(s.startedAt)}</span>
          <span class="history-player">${s.playerId}</span>
          <span class="history-activity">${formatActivity(s, titles)}</span>
          <span class="history-score">${formatScore(s)}</span>
          ${
            canReplay
              ? `<button type="button" class="btn ghost compact history-replay" data-session-id="${s.id}">Replay</button>`
              : `<span class="history-replay-missing" title="No skeleton recording for this session"></span>`
          }
        </li>`
        })
        .join('')}
    </ul>
  `

  if (!opts.onReplay || !opts.recordings) return
  container.querySelectorAll<HTMLButtonElement>('.history-replay').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.sessionId
      const session = sessions.find((s) => s.id === id)
      if (session) opts.onReplay?.(session)
    })
  })
}

/** Leaderboard <select> values: catalog keys, plus legacy aliases. */
export type LeaderboardActivityFilter = ActivityKey | 'squat' | 'targets' | 'dodge' | `yoga:${string}`

function parseLeaderboardActivity(activityKind: LeaderboardActivityFilter): Activity {
  if (isActivityKey(activityKind)) return activityFromKey(activityKind)
  if (activityKind.startsWith('yoga:')) {
    const poseKey = `pose:${activityKind.slice(5)}`
    if (isActivityKey(poseKey)) return activityFromKey(poseKey)
  }
  if (activityKind === 'targets' || activityKind === 'dodge' || activityKind === 'squat') {
    return { kind: activityKind }
  }
  return { kind: 'squat' }
}

export async function renderLeaderboard(
  container: HTMLElement,
  store: SessionStore,
  period: LeaderboardPeriod,
  activityKind: LeaderboardActivityFilter = 'exercise:squat',
): Promise<void> {
  const sessions = await store.list({ limit: 500 })
  const titles = await loadCatalog()
  const activity = parseLeaderboardActivity(activityKind)
  const key = activityKey(activity)
  const rows = rankPlayers(sessions, key, period, Date.now())
  const label = titles[key]?.title ?? activityKind
  if (rows.length === 0) {
    container.innerHTML = `<p class="empty-note">No ${label} scores for this period yet.</p>`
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
          <span class="lb-value">${Number.isInteger(r.value) ? r.value : r.value.toFixed(2)}</span>
          <span class="lb-sessions">${r.sessions} sessions</span>
        </li>`,
        )
        .join('')}
    </ol>
  `
}
