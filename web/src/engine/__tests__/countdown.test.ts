import { describe, expect, it } from 'vitest'
import {
  countdownLabel,
  createCountdown,
  tickCountdown,
} from '../countdown'

describe('engine/countdown', () => {
  it('counts 3-2-1 then Go! then done', () => {
    let state = createCountdown(0, 3)
    expect(countdownLabel(state)).toBe('3')
    state = tickCountdown(state, 800)
    expect(countdownLabel(state)).toBe('2')
    state = tickCountdown(state, 1600)
    expect(countdownLabel(state)).toBe('1')
    state = tickCountdown(state, 2400)
    expect(countdownLabel(state)).toBe('Go!')
    state = tickCountdown(state, 3000)
    expect(state.phase).toBe('done')
  })
})
