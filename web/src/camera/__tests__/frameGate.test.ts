import { describe, expect, it } from 'vitest'
import { shouldProcessFrame } from '../frameGate'

describe('shouldProcessFrame', () => {
  it('skips duplicate webcam frames when currentTime is unchanged', () => {
    const r = shouldProcessFrame({
      syntheticStream: false,
      videoCurrentTime: 1.25,
      lastVideoTime: 1.25,
      nowMs: 1000,
      lastTsMs: 900,
    })
    expect(r.process).toBe(false)
  })

  it('processes a new webcam frame and advances lastVideoTime', () => {
    const r = shouldProcessFrame({
      syntheticStream: false,
      videoCurrentTime: 1.5,
      lastVideoTime: 1.25,
      nowMs: 1000,
      lastTsMs: 900,
    })
    expect(r).toEqual({ process: true, nextLastVideoTime: 1.5 })
  })

  it('keeps sampling a synthetic demo/fixture stream when currentTime is stuck at 0 (Safari)', () => {
    // First frame
    const a = shouldProcessFrame({
      syntheticStream: true,
      videoCurrentTime: 0,
      lastVideoTime: -1,
      nowMs: 100,
      lastTsMs: 0,
    })
    expect(a.process).toBe(true)

    // Later rAFs with currentTime still 0 must still process (wall-clock gate).
    const b = shouldProcessFrame({
      syntheticStream: true,
      videoCurrentTime: 0,
      lastVideoTime: -1,
      nowMs: 120,
      lastTsMs: 100,
    })
    expect(b.process).toBe(true)

    // Too soon after lastTs → throttle
    const c = shouldProcessFrame({
      syntheticStream: true,
      videoCurrentTime: 0,
      lastVideoTime: -1,
      nowMs: 104,
      lastTsMs: 100,
    })
    expect(c.process).toBe(false)
  })
})
