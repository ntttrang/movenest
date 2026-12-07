import type { ActivityKey } from '@movenest/shared'

/** One shape for Nest Party, workouts and yoga sessions. */
export interface SequenceStep<Cfg = unknown> {
  key: ActivityKey
  config?: Cfg
  durationMs?: number
  restMs?: number
  target?: { reps?: number; holdMs?: number }
}

export interface Sequence {
  id: string
  title: string
  steps: readonly SequenceStep[]
}

export function partySequence(keys: readonly ActivityKey[], roundMs = 30_000): Sequence {
  return {
    id: 'party:nest-party',
    title: 'Nest Party',
    steps: keys.map((key) => ({ key, durationMs: roundMs, restMs: 1200 })),
  }
}

export interface SequenceCursor {
  index: number
  /** 'play' during a step, 'rest' between steps, 'done' after the last. */
  mode: 'play' | 'rest' | 'done'
}

export function advanceSequence(cursor: SequenceCursor, sequence: Sequence): SequenceCursor {
  if (cursor.mode === 'done') return cursor
  if (cursor.mode === 'play') {
    const step = sequence.steps[cursor.index]
    if (step?.restMs) return { index: cursor.index, mode: 'rest' }
    return next(cursor, sequence)
  }
  return next(cursor, sequence)
}

function next(cursor: SequenceCursor, sequence: Sequence): SequenceCursor {
  const index = cursor.index + 1
  if (index >= sequence.steps.length) return { index, mode: 'done' }
  return { index, mode: 'play' }
}
