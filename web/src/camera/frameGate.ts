/**
 * Decide whether this animation frame should run pose detection / game tick.
 *
 * Live webcam frames advance HTMLVideoElement.currentTime, so we can skip
 * duplicate rAFs. Canvas.captureStream demos and fixtures often leave
 * currentTime stuck (notably Safari/WebKit), so those must use wall-clock
 * rAF timing instead — otherwise Try demo pose freezes after the first frame.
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
  const minIntervalMs = opts.minIntervalMs ?? 8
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
