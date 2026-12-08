/** Default demo image stream rate (`createImageDemoStream` fps=15). */
export const DEMO_STREAM_INTERVAL_MS = Math.ceil(1000 / 15)

/** Fixture ticks stay dense so `?timeScale=` can catch up. */
export const FIXTURE_STREAM_INTERVAL_MS = 8

/**
 * Decide whether this animation frame should run pose detection / game tick.
 *
 * Live webcam / phone frames advance HTMLVideoElement.currentTime, so we can
 * skip duplicate rAFs. Canvas.captureStream demos and fixtures often leave
 * currentTime stuck (notably Safari/WebKit), so those must use wall-clock
 * rAF timing instead — otherwise Try demo pose freezes after the first frame.
 *
 * Callers must set `syntheticStream` only for canvas/fixture sources — not
 * merely because a stop callback exists (phone relay also has a cleanup).
 */
export function shouldProcessFrame(opts: {
  syntheticStream: boolean
  videoCurrentTime: number
  lastVideoTime: number
  nowMs: number
  lastTsMs: number
  /** Min interval between synthetic frames (ms). */
  minIntervalMs?: number
}): { process: boolean; nextLastVideoTime: number } {
  const minIntervalMs = opts.minIntervalMs ?? FIXTURE_STREAM_INTERVAL_MS
  if (opts.syntheticStream) {
    if (opts.lastTsMs > 0 && opts.nowMs - opts.lastTsMs < minIntervalMs) {
      return { process: false, nextLastVideoTime: opts.lastVideoTime }
    }
    return { process: true, nextLastVideoTime: opts.lastVideoTime }
  }
  if (opts.videoCurrentTime === opts.lastVideoTime) {
    return { process: false, nextLastVideoTime: opts.lastVideoTime }
  }
  return { process: true, nextLastVideoTime: opts.videoCurrentTime }
}
