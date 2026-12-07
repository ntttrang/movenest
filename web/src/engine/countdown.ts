export type CountdownPhase = 'idle' | 'running' | 'done'

export interface CountdownState {
  phase: CountdownPhase
  /** 3, 2, 1, or 0 meaning "Go!". */
  value: number
  startedAt: number
  /** Wall-clock ms when the countdown finishes (activity may start). */
  endsAt: number
  lastAnnounced: number | null
}

const STEP_MS = 750

export function createCountdown(nowMs: number, from = 3): CountdownState {
  return {
    phase: 'running',
    value: from,
    startedAt: nowMs,
    endsAt: nowMs + from * STEP_MS + STEP_MS,
    lastAnnounced: null,
  }
}

export function idleCountdown(): CountdownState {
  return {
    phase: 'idle',
    value: 0,
    startedAt: 0,
    endsAt: 0,
    lastAnnounced: null,
  }
}

export function tickCountdown(
  state: CountdownState,
  nowMs: number,
): CountdownState {
  if (state.phase !== 'running') return state
  const elapsed = nowMs - state.startedAt
  if (elapsed >= state.endsAt - state.startedAt) {
    return { ...state, phase: 'done', value: 0 }
  }
  const step = Math.floor(elapsed / STEP_MS)
  const remaining = Math.max(0, 3 - step)
  return { ...state, value: remaining }
}

export function countdownLabel(state: CountdownState): string | null {
  if (state.phase !== 'running') return null
  if (state.value <= 0) return 'Go!'
  return String(state.value)
}
