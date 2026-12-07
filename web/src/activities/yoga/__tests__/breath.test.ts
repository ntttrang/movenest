import { describe, expect, it } from 'vitest'
import type { StepCtx } from '../../../engine/activity'
import type { FrameInput } from '../../../engine/types'
import { breathDefinition } from '../breath'

const ctx = { emit: () => undefined } as unknown as StepCtx

const init = {
  seed: 1,
  slots: [{ slot: 0 as const, playerId: 'p', name: 'Kip', color: '#3dd6c6', kind: 'human' as const }],
  difficulty: 'beginner' as const,
  nowMs: 0,
}

function empty(tMs: number): FrameInput {
  return { tMs, dtMs: 100, aspect: 16 / 9, bodies: [null] }
}

describe('moon breath', () => {
  it('stays within 50 ms of a 4 minute clock with nobody in frame', () => {
    const def = breathDefinition('flow:moon-breath')
    let state = def.init({ ...init, config: { kids: false } })
    for (let t = 0; t <= 240_000; t += 100) state = def.step(state, empty(t), ctx)
    expect(Math.abs(state.elapsed - 240_000)).toBeLessThanOrEqual(50)
    expect(def.phase(state)).toBe('complete')
    const score = def.result(state, 0)?.score
    expect(score?.kind).toBe('flow')
    if (score?.kind === 'flow') {
      expect(score.minutes).toBeCloseTo(4, 2)
      expect(score.posesHeld).toBe(15)
    }
  })

  it('uses a 3 second box when the kids pace is on', () => {
    const def = breathDefinition('flow:moon-breath')
    const state = def.init({ ...init, config: { kids: true, durationMs: 12_000 } })
    expect(state.phaseMs).toBe(3_000)
    const later = def.step(state, empty(3_000), ctx)
    expect(later.elapsed).toBe(3_000)
    expect(def.hud(later)[0]?.cue).toBe('Hold')
  })
})

describe('starlight rest', () => {
  it('advances the scan with no body in frame', () => {
    const def = breathDefinition('flow:starlight-rest')
    let state = def.init({ ...init, config: { durationMs: 6_000 } })
    state = def.step(state, empty(3_000), ctx)
    expect(def.hud(state)[0]?.cue).not.toBe('Feet')
    state = def.step(state, empty(6_000), ctx)
    expect(def.phase(state)).toBe('complete')
    expect(state.stillMs).toBe(0)
  })
})
