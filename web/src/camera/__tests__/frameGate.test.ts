import { describe, expect, it } from 'vitest'
import {
  DEMO_STREAM_INTERVAL_MS,
  FIXTURE_STREAM_INTERVAL_MS,
  shouldProcessFrame,
} from '../frameGate'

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

  it('does not treat a live phone cleanup callback as synthetic (currentTime gate)', () => {
    // Phone relay passes a stop callback but is a real MediaStream — must dedupe.
    const r = shouldProcessFrame({
      syntheticStream: false,
      videoCurrentTime: 2.0,
      lastVideoTime: 2.0,
      nowMs: 500,
      lastTsMs: 400,
    })
    expect(r.process).toBe(false)
  })

  it('keeps sampling a synthetic demo/fixture stream when currentTime is stuck at 0 (Safari)', () => {
    const a = shouldProcessFrame({
      syntheticStream: true,
      videoCurrentTime: 0,
      lastVideoTime: -1,
      nowMs: 100,
      lastTsMs: 0,
      minIntervalMs: DEMO_STREAM_INTERVAL_MS,
    })
    expect(a.process).toBe(true)

    const b = shouldProcessFrame({
      syntheticStream: true,
      videoCurrentTime: 0,
      lastVideoTime: -1,
      nowMs: 100 + DEMO_STREAM_INTERVAL_MS,
      lastTsMs: 100,
      minIntervalMs: DEMO_STREAM_INTERVAL_MS,
    })
    expect(b.process).toBe(true)

    const c = shouldProcessFrame({
      syntheticStream: true,
      videoCurrentTime: 0,
      lastVideoTime: -1,
      nowMs: 100 + DEMO_STREAM_INTERVAL_MS - 1,
      lastTsMs: 100,
      minIntervalMs: DEMO_STREAM_INTERVAL_MS,
    })
    expect(c.process).toBe(false)
  })

  it('throttles demo detect to ~15 fps while fixtures stay denser', () => {
    expect(DEMO_STREAM_INTERVAL_MS).toBeGreaterThanOrEqual(60)
    expect(FIXTURE_STREAM_INTERVAL_MS).toBeLessThan(DEMO_STREAM_INTERVAL_MS)
  })
})
