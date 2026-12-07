import { describe, expect, it, vi } from 'vitest'
import {
  asPlayerId,
  asSessionId,
  createEmptyRecording,
  type SessionResult,
} from '@movenest/shared'
import { MemorySessionStore } from '../../storage'
import type { RecordingStore } from '../../storage/recordingStore'
import { renderHistory, renderLeaderboard } from '../history'

function session(
  partial: Partial<SessionResult> & Pick<SessionResult, 'score' | 'activity'>,
): SessionResult {
  return {
    id: asSessionId(partial.id ?? '01HXTESTSESSION000000000001'),
    playerId: asPlayerId(partial.playerId ?? 'player-1'),
    activity: partial.activity,
    score: partial.score,
    startedAt: partial.startedAt ?? '2026-12-07T01:00:00.000Z',
    endedAt: partial.endedAt ?? '2026-12-07T01:05:00.000Z',
  }
}

describe('history + leaderboard UI', () => {
  it('renders empty history note', async () => {
    const el = document.createElement('div')
    await renderHistory(el, new MemorySessionStore())
    expect(el.textContent).toMatch(/No sessions yet/)
  })

  it('lists saved sessions and ranks players', async () => {
    const store = new MemorySessionStore()
    await store.save(
      session({
        score: { kind: 'reps', reps: 5 },
        activity: { kind: 'squat' },
        playerId: asPlayerId('player-1'),
      }),
    )
    await store.save(
      session({
        id: asSessionId('01HXTESTSESSION000000000002'),
        score: { kind: 'reps', reps: 12 },
        activity: { kind: 'squat' },
        playerId: asPlayerId('player-2'),
        startedAt: '2026-12-07T02:00:00.000Z',
        endedAt: '2026-12-07T02:05:00.000Z',
      }),
    )

    const history = document.createElement('div')
    await renderHistory(history, store)
    expect(history.textContent).toMatch(/player-1/)
    expect(history.textContent).toMatch(/5 reps/)
    expect(history.textContent).toMatch(/12 reps/)

    const board = document.createElement('div')
    await renderLeaderboard(board, store, 'all', 'exercise:squat')
    expect(board.textContent).toMatch(/player-2/)
    expect(board.textContent).toMatch(/#1/)
    expect(board.textContent).toMatch(/12/)
  })

  it('shows a Replay button when a local recording exists', async () => {
    const store = new MemorySessionStore()
    const s = session({
      id: asSessionId('01HXTESTSESSION000000000003'),
      score: { kind: 'reps', reps: 2 },
      activity: { kind: 'squat' },
    })
    await store.save(s)
    const recordings: RecordingStore = {
      save: async () => undefined,
      get: async (id) => (id === s.id ? createEmptyRecording() : null),
    }
    const onReplay = vi.fn()
    const el = document.createElement('div')
    await renderHistory(el, store, { recordings, onReplay })
    const btn = el.querySelector('.history-replay') as HTMLButtonElement
    expect(btn).toBeTruthy()
    btn.click()
    expect(onReplay).toHaveBeenCalledWith(expect.objectContaining({ id: s.id }))
  })
})
