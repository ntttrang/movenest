import { describe, expect, it } from 'vitest'
import type { StepCtx } from '../../../engine/activity'
import { LM } from '../../../engine/landmarks'
import type { BodyFrame, FrameInput, Joint } from '../../../engine/types'
import {
  CUE_COOLDOWN_MS,
  CUE_MIN_VIOLATION_MS,
  createCueArbiter,
  updateCueArbiter,
} from '../cueArbiter'
import {
  exerciseDefinition,
  pushGymKey,
  pushGymPad,
  resetGymInput,
  workoutDefinition,
} from '../session'

const ctx = { emit: () => undefined } as unknown as StepCtx

function joints(mutate?: (j: Joint[]) => void): Joint[] {
  const j: Joint[] = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, v: 1 }))
  j[LM.NOSE] = { x: 0.5, y: 0.16, v: 1 }
  j[LM.LEFT_SHOULDER] = { x: 0.42, y: 0.3, v: 1 }
  j[LM.RIGHT_SHOULDER] = { x: 0.58, y: 0.3, v: 1 }
  j[LM.LEFT_HIP] = { x: 0.45, y: 0.55, v: 1 }
  j[LM.RIGHT_HIP] = { x: 0.55, y: 0.55, v: 1 }
  j[LM.LEFT_KNEE] = { x: 0.44, y: 0.72, v: 1 }
  j[LM.RIGHT_KNEE] = { x: 0.56, y: 0.72, v: 1 }
  j[LM.LEFT_ANKLE] = { x: 0.43, y: 0.9, v: 1 }
  j[LM.RIGHT_ANKLE] = { x: 0.57, y: 0.9, v: 1 }
  j[LM.LEFT_WRIST] = { x: 0.4, y: 0.5, v: 1 }
  j[LM.RIGHT_WRIST] = { x: 0.6, y: 0.5, v: 1 }
  mutate?.(j)
  return j
}

function frame(tMs: number, mutate?: (j: Joint[]) => void): FrameInput {
  const bodyJoints = joints(mutate)
  const body: BodyFrame = {
    slot: 0,
    joints: bodyJoints,
    raw: bodyJoints,
    L: 0.25,
    W: 0.16,
    hipCenter: { x: 0.5, y: 0.55 },
    shoulderCenter: { x: 0.5, y: 0.3 },
    regions: { head: true, arms: true, hips: true, knees: true, ankles: true },
    baseline: null,
  }
  return { tMs, dtMs: 16, aspect: 16 / 9, bodies: [body] }
}

describe('cue arbiter', () => {
  it('shows the higher-priority violation and respects cooldown', () => {
    let state = createCueArbiter()
    const both = [
      { id: 'sit_lower', priority: 4, text: 'Sit lower' },
      { id: 'knees_out', priority: 6, text: 'Knees out' },
    ]
    let out = updateCueArbiter(state, both, 0)
    expect(out.text).toBe('')
    out = updateCueArbiter(out.state, both, CUE_MIN_VIOLATION_MS)
    expect(out.text).toBe('Knees out')
    expect(out.speak).toBe(true)
    state = out.state
    out = updateCueArbiter(state, [{ id: 'sit_lower', priority: 4, text: 'Sit lower' }], CUE_MIN_VIOLATION_MS + 50)
    expect(out.id).toBe('knees_out')
    expect(out.speak).toBe(false)
    out = updateCueArbiter(
      out.state,
      [{ id: 'sit_lower', priority: 4, text: 'Sit lower' }],
      CUE_MIN_VIOLATION_MS + CUE_COOLDOWN_MS + 1,
    )
    expect(out.text).toBe('Sit lower')
    expect(out.speak).toBe(true)
    expect(out.state.counts.sit_lower).toBe(1)
    expect(out.state.counts.knees_out).toBe(1)
  })
})

describe('gym exercises', () => {
  it('counts a squat rep and prefers knees-out over sit-lower', () => {
    const def = exerciseDefinition('exercise:squat')
    let state = def.init({
      seed: 1,
      slots: [{ slot: 0, playerId: 'p', name: 'Kip', color: '#3dd6c6', kind: 'human' }],
      difficulty: 'beginner',
      config: undefined,
      nowMs: 0,
    })
    state = def.step(state, frame(0), ctx)
    const drop = (j: Joint[]) => {
      j[LM.LEFT_HIP]!.y = 0.7
      j[LM.RIGHT_HIP]!.y = 0.7
    }
    state = def.step(state, frame(200, drop), ctx)
    state = def.step(state, frame(400, drop), ctx)
    state = def.step(state, frame(900), ctx)
    expect(state.reps).toBe(1)

    const narrow = (j: Joint[]) => {
      j[LM.LEFT_HIP]!.y = 0.59
      j[LM.RIGHT_HIP]!.y = 0.59
      j[LM.LEFT_KNEE]!.x = 0.48
      j[LM.RIGHT_KNEE]!.x = 0.52
    }
    state = def.step(state, frame(1200, narrow), ctx)
    state = def.step(state, frame(1600, narrow), ctx)
    expect(state.cueText).toBe('Knees out')
    const result = def.result(state, 0)
    expect(result?.metrics?.cues?.knees_out).toBe(1)
  })

  it('announces the shoulder fallback when hips disappear', () => {
    const def = exerciseDefinition('exercise:squat')
    let state = def.init({
      seed: 1,
      slots: [{ slot: 0, playerId: 'p', name: 'Kip', color: '#3dd6c6', kind: 'human' }],
      difficulty: 'beginner',
      config: undefined,
      nowMs: 0,
    })
    state = def.step(state, frame(0), ctx)
    const hide = (j: Joint[]) => {
      j[LM.LEFT_HIP]!.v = 0
      j[LM.RIGHT_HIP]!.v = 0
    }
    state = def.step(state, frame(50, hide), ctx)
    state = def.step(state, frame(400, hide), ctx)
    state = def.step(state, frame(800, hide), ctx)
    expect(state.cueText).toBe('Counting from shoulders')
    expect(def.result(state, 0)?.metrics?.fallback?.shoulderMs).toBeGreaterThan(0)
  })
})

describe('workouts', () => {
  it('auto-advances, pauses, skips, and the summary matches the blocks', () => {
    resetGymInput()
    const def = workoutDefinition('workout:wake-up-five')
    expect(def.durationMs).toBe(5 * 60_000 + 5_000)
    let catalogState = def.init({
      seed: 1,
      slots: [{ slot: 0, playerId: 'p', name: 'Kip', color: '#3dd6c6', kind: 'human' }],
      difficulty: 'beginner',
      config: {},
      nowMs: 0,
    })
    expect(catalogState.blockMs).toBe(52_000)
    catalogState = def.step(catalogState, frame(0), ctx)
    catalogState = def.step(catalogState, frame(2000), ctx)
    expect(catalogState.index).toBe(0)

    let state = def.init({
      seed: 1,
      slots: [{ slot: 0, playerId: 'p', name: 'Kip', color: '#3dd6c6', kind: 'human' }],
      difficulty: 'beginner',
      config: { blockMs: 2000 },
      nowMs: 0,
    })
    state = def.step(state, frame(0), ctx)
    state = def.step(state, frame(2000), ctx)
    expect(state.index).toBe(1)
    expect(state.doneBlocks[0]?.key).toBe('exercise:jumping-jack')

    pushGymKey('p')
    state = def.step(state, frame(2100), ctx)
    expect(state.paused).toBe(true)
    const rest = state.restMs
    state = def.step(state, frame(4000), ctx)
    expect(state.restMs).toBe(rest)
    pushGymKey('p')
    state = def.step(state, frame(4100), ctx)
    expect(state.paused).toBe(false)

    for (let i = 0; i < 4; i++) {
      pushGymKey('n')
      state = def.step(state, frame(4200 + i), ctx)
    }
    expect(state.done).toBe(true)
    expect(def.phase(state)).toBe('complete')
    const result = def.result(state, 0)
    expect(result?.score).toMatchObject({ kind: 'workout', blocksDone: 5, blocksTotal: 5 })
    expect(result?.blocks?.map((b) => b.key)).toEqual([
      'exercise:jumping-jack',
      'exercise:squat',
      'exercise:high-knees',
      'exercise:reverse-lunge',
      'exercise:squat-hold',
    ])

    resetGymInput()
    pushGymPad({ skip: true })
    const leg = workoutDefinition('workout:leg-day-lite')
    let legState = leg.init({
      seed: 2,
      slots: [{ slot: 0, playerId: 'p', name: 'Kip', color: '#3dd6c6', kind: 'human' }],
      difficulty: 'beginner',
      config: undefined,
      nowMs: 0,
    })
    legState = leg.step(legState, frame(0), ctx)
    expect(legState.index).toBe(1)
  })
})
