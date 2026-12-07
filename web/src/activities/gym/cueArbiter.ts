/** One spoken cue at a time. A violation must last 300 ms before it can show. */

export interface CueCandidate {
  id: string
  priority: number
  text: string
}

export interface CueArbiterState {
  activeId: string | null
  activeText: string
  activePriority: number
  /** When the current cue started displaying. */
  shownAt: number
  lastSpokenAt: number
  violationSince: Record<string, number>
  counts: Record<string, number>
}

export const CUE_MIN_VIOLATION_MS = 300
export const CUE_COOLDOWN_MS = 2500

export function createCueArbiter(): CueArbiterState {
  return {
    activeId: null,
    activeText: '',
    activePriority: 0,
    shownAt: 0,
    lastSpokenAt: -1e9,
    violationSince: {},
    counts: {},
  }
}

export function updateCueArbiter(
  state: CueArbiterState,
  candidates: readonly CueCandidate[],
  nowMs: number,
): { state: CueArbiterState; text: string; id: string | null; speak: boolean } {
  const ids = new Set(candidates.map((c) => c.id))
  const violationSince = { ...state.violationSince }
  for (const id of Object.keys(violationSince)) {
    if (!ids.has(id)) delete violationSince[id]
  }
  for (const c of candidates) {
    if (violationSince[c.id] === undefined) violationSince[c.id] = nowMs
  }
  const ready = candidates.filter(
    (c) => nowMs - (violationSince[c.id] ?? nowMs) >= CUE_MIN_VIOLATION_MS,
  )
  ready.sort((a, b) => b.priority - a.priority)
  const top = ready[0] ?? null
  const counts = { ...state.counts }
  if (!top) {
    return {
      state: {
        ...state,
        activeId: null,
        activeText: '',
        activePriority: 0,
        violationSince,
        counts,
      },
      text: '',
      id: null,
      speak: false,
    }
  }
  const same = state.activeId === top.id
  const higher = !same && (state.activeId === null || top.priority > state.activePriority)
  const cooled = nowMs - state.lastSpokenAt >= CUE_COOLDOWN_MS
  const canSwitch = same || higher || cooled
  if (!canSwitch) {
    return {
      state: { ...state, violationSince, counts },
      text: state.activeText,
      id: state.activeId,
      speak: false,
    }
  }
  const speak = !same
  if (speak) counts[top.id] = (counts[top.id] ?? 0) + 1
  return {
    state: {
      ...state,
      activeId: top.id,
      activeText: top.text,
      activePriority: top.priority,
      shownAt: same ? state.shownAt : nowMs,
      lastSpokenAt: speak ? nowMs : state.lastSpokenAt,
      violationSince,
      counts,
    },
    text: top.text,
    id: top.id,
    speak,
  }
}
