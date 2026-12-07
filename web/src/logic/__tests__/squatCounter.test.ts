import { describe, expect, it } from 'vitest'
import type { LandmarkLike } from '../angles'
import {
  createSquatCounterState,
  resetSquatCounter,
  updateSquatCounter,
  type SquatCounterConfig,
} from '../squatCounter'

const config: SquatCounterConfig = {
  downThresholdDeg: 100,
  upThresholdDeg: 155,
  smoothingAlpha: 1, // no lag in tests
  minVisibility: 0.5,
  downDepthTorsos: 0.28,
  upDepthTorsos: 0.1,
}

/** Build landmarks whose average knee angle approximates `deg`. */
function landmarksAtAngle(deg: number): LandmarkLike[] {
  const landmarks: LandmarkLike[] = Array.from({ length: 33 }, () => ({
    x: 0,
    y: 0,
    visibility: 1,
  }))
  const rad = ((180 - deg) * Math.PI) / 180
  for (const [hip, knee, ankle, dir] of [
    [23, 25, 27, 1],
    [24, 26, 28, -1],
  ] as const) {
    landmarks[hip] = { x: 0.5, y: 0.4, visibility: 1 }
    landmarks[knee] = { x: 0.5, y: 0.6, visibility: 1 }
    landmarks[ankle] = {
      x: 0.5 + dir * Math.sin(rad) * 0.2,
      y: 0.6 + Math.cos(rad) * 0.2,
      visibility: 1,
    }
  }
  return landmarks
}

describe('updateSquatCounter', () => {
  it('starts ready in standing phase', () => {
    const state = createSquatCounterState()
    expect(state.phase).toBe('standing')
    expect(state.reps).toBe(0)
    expect(state.cue).toBe('ready')
  })

  it('shows go_lower while descending but not yet deep enough', () => {
    let state = createSquatCounterState()
    state = updateSquatCounter(state, landmarksAtAngle(130), 0, config)
    expect(state.phase).toBe('standing')
    expect(state.cue).toBe('go_lower')
    expect(state.reps).toBe(0)
  })

  it('enters down phase below the down threshold', () => {
    let state = createSquatCounterState()
    state = updateSquatCounter(state, landmarksAtAngle(90), 10, config)
    expect(state.phase).toBe('down')
    expect(state.reps).toBe(0)
  })

  it('counts one rep when rising past the up threshold after a deep squat', () => {
    let state = createSquatCounterState()
    state = updateSquatCounter(state, landmarksAtAngle(170), 0, config)
    state = updateSquatCounter(state, landmarksAtAngle(90), 100, config)
    expect(state.phase).toBe('down')
    state = updateSquatCounter(state, landmarksAtAngle(170), 200, config)
    expect(state.phase).toBe('standing')
    expect(state.reps).toBe(1)
    expect(state.cue).toBe('good_rep')
    expect(state.lastRepAt).toBe(200)
  })

  it('does not double-count when jittering near the up threshold', () => {
    let state = createSquatCounterState()
    state = updateSquatCounter(state, landmarksAtAngle(90), 0, config)
    state = updateSquatCounter(state, landmarksAtAngle(170), 50, config)
    expect(state.reps).toBe(1)

    // Jitter below up threshold without going deep again — still standing, no new rep.
    state = updateSquatCounter(state, landmarksAtAngle(150), 60, config)
    state = updateSquatCounter(state, landmarksAtAngle(170), 70, config)
    expect(state.reps).toBe(1)

    // Full second squat required.
    state = updateSquatCounter(state, landmarksAtAngle(85), 100, config)
    state = updateSquatCounter(state, landmarksAtAngle(170), 150, config)
    expect(state.reps).toBe(2)
  })

  it('reset clears reps and phase', () => {
    let state = createSquatCounterState()
    state = updateSquatCounter(state, landmarksAtAngle(90), 0, config)
    state = updateSquatCounter(state, landmarksAtAngle(170), 50, config)
    expect(state.reps).toBe(1)
    state = resetSquatCounter()
    expect(state.reps).toBe(0)
    expect(state.phase).toBe('standing')
    expect(state.cue).toBe('ready')
  })

  it('clears sticky go_lower when the player stands back up without completing a rep', () => {
    let state = createSquatCounterState()
    state = updateSquatCounter(state, landmarksAtAngle(130), 0, config)
    expect(state.cue).toBe('go_lower')
    state = updateSquatCounter(state, landmarksAtAngle(170), 50, config)
    expect(state.phase).toBe('standing')
    expect(state.reps).toBe(0)
    expect(state.cue).toBe('ready')
  })
})
