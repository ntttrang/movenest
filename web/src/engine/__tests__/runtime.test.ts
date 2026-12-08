import { describe, expect, it } from 'vitest'
import type { ActivityDefinition } from '../activity'
import { lerpJoints, startRun } from '../runtime'
import type { Slot } from '../types'

const slots = [
  { slot: 0 as Slot, playerId: 'p1', name: 'Kip', color: '#3dd6c6', kind: 'human' as const },
]

function tickDef(): ActivityDefinition<{ n: number }, undefined> {
  return {
    key: 'game:statue-stop',
    framing: 'none',
    players: { min: 1, max: 1 },
    rules: { title: 'Tick', rule: 'Stand still.', demo: 'freeze' },
    durationMs: 1000,
    init: () => ({ n: 0 }),
    step: (state) => ({ n: state.n + 1 }),
    draw: () => {},
    hud: (state) => [{ label: 'Kip', primary: String(state.n), cue: '', color: '#3dd6c6' }],
    phase: () => 'playing',
    result: (state) => ({ score: { kind: 'reps', reps: state.n } }),
  }
}

function practiceDef(): ActivityDefinition<{ n: number; caught: boolean }, undefined> {
  return {
    key: 'game:dumpling-catch',
    framing: 'hips-up',
    players: { min: 1, max: 1 },
    rules: { title: 'Practice', rule: 'Catch.', demo: 'catch' },
    durationMs: 1000,
    intro: { durationMs: 200 },
    practice: { timeoutMs: 5000 },
    init: () => ({ n: 0, caught: false }),
    step: (state, _f, ctx) => {
      if (!state.caught) {
        ctx.emit({ type: 'practice-done' })
        return { n: state.n + 1, caught: true }
      }
      return { ...state, n: state.n + 1 }
    },
    draw: () => {},
    hud: () => [{ label: 'Kip', primary: '0', cue: '', color: '#3dd6c6' }],
    phase: () => 'playing',
    result: () => ({ score: { kind: 'points', points: 0, hits: 0, misses: 0 } }),
  }
}

describe('activity runtime', () => {
  it('walks intro, countdown, play, then summary', async () => {
    const run = startRun(tickDef(), { slots, difficulty: 'beginner', seed: 1, timeScale: 1 })
    run.onPoses([[]], 0)
    expect(run.phase).toBe('intro')
    run.onPoses([[]], 500)
    expect(run.phase).toBe('intro')
    run.onPoses([[]], 1500)
    expect(run.phase).toBe('countdown')
    run.onPoses([[]], 4500)
    expect(run.phase).toBe('playing')
    expect(run.hud()[0]?.primary).toBe('1')
    run.onPoses([[]], 4500 + 1000)
    expect(run.phase).toBe('summary')
    const outcome = await run.outcome
    expect(outcome.key).toBe('game:statue-stop')
    expect(outcome.seed).toBe(1)
    expect(outcome.perSlot[0]?.score).toMatchObject({ kind: 'reps' })
  })

  it('skips the intro when asked', () => {
    const run = startRun(tickDef(), { slots, difficulty: 'beginner', seed: 2, skipIntro: true })
    run.onPoses([[]], 0)
    expect(run.phase).toBe('countdown')
  })

  it('interpolates joints for smooth attached art', () => {
    const mid = lerpJoints(
      [{ x: 0, y: 0.2, v: 1 }],
      [{ x: 1, y: 0.2, v: 1 }],
      0.5,
    )
    expect(mid[0]?.x).toBeCloseTo(0.5)
    const run = startRun(tickDef(), { slots, difficulty: 'beginner', seed: 3, skipIntro: true })
    run.onPoses([[{ x: 0.2, y: 0.4, visibility: 1 }]], 4000)
    run.onPoses([[{ x: 0.8, y: 0.4, visibility: 1 }]], 4200)
    const joints = run.bodiesAt(0.5)[0]
    expect(joints?.[0]?.x).toBeGreaterThan(0.2)
    expect(joints?.[0]?.x).toBeLessThan(0.8)
  })

  it('draw between poses yields monotonic wrist positions', () => {
    const run = startRun(tickDef(), { slots, difficulty: 'beginner', seed: 4, skipIntro: true })
    run.onPoses([[{ x: 0.1, y: 0.5, visibility: 1 }]], 4000)
    run.onPoses([[{ x: 0.9, y: 0.5, visibility: 1 }]], 4160)
    const xs: number[] = []
    for (let i = 0; i < 4; i++) {
      const alpha = i / 3
      const j = run.bodiesAt(alpha)[0]
      xs.push(j?.[0]?.x ?? 0)
    }
    for (let i = 1; i < xs.length; i++) {
      expect(xs[i]!).toBeGreaterThanOrEqual(xs[i - 1]! - 1e-9)
    }
  })

  it('practice ends on practice-done and then countdown starts', () => {
    const run = startRun(practiceDef(), { slots, difficulty: 'beginner', seed: 5 })
    run.onPoses([[]], 0)
    expect(run.phase).toBe('intro')
    // After intro (200ms), practice step emits practice-done immediately → countdown
    run.onPoses([[]], 250)
    expect(run.phase).toBe('countdown')
  })

  it('without practice the phase order is unchanged', () => {
    const run = startRun(tickDef(), { slots, difficulty: 'beginner', seed: 6 })
    run.onPoses([[]], 0)
    expect(run.phase).toBe('intro')
    run.onPoses([[]], 1100)
    expect(run.phase).toBe('countdown')
    run.onPoses([[]], 4100)
    expect(run.phase).toBe('playing')
  })
})
