/**
 * Decoupled detect/render loop — lazy-loaded so the entry stays under budget.
 */
import { POSE_CONNECTIONS } from '@movenest/shared'
import {
  DEMO_STREAM_INTERVAL_MS,
  FIXTURE_STREAM_INTERVAL_MS,
  shouldProcessFrame,
} from '../camera/frameGate'
import { mirrorLandmarksToScreen } from '../engine/body'
import { countdownLabel, idleCountdown, tickCountdown } from '../engine/countdown'
import { drawCountdownOverlay, drawFramingBanner } from '../engine/draw'
import { checkFraming } from '../engine/landmarks'
import { drawSkeletons } from '../pose/drawSkeleton'
import { renderActivityHud } from '../ui/render'
import { parseSlowDetectMs } from '../camera/slowDetect'

export interface PoseHost {
  get: () => any
  set: (patch: Record<string, unknown>) => void
  $: (id: string) => HTMLElement
  scaledNow: (wall: number) => number
  speakCueFromHud: () => void
  beginCountdownThenActivity: () => void
  startActivity: (t: number) => Promise<void>
  persistSessionSnapshot: () => Promise<void>
  openRoundSummary: () => void
  updateStatus: (s: any, d?: string) => void
  stopLoop: () => void
  finishCatalog: () => Promise<void>
  syncHud: () => void
  resizeOverlay: () => void
  audioBus: any
  perf: any
  debugPerf: boolean
  timeScale: number
}

export function createPoseHandlers(host: PoseHost) {
  const slowDetectMs = parseSlowDetectMs()
  const applyPoses = (
    wallTs: number,
    screenPoses: Array<Array<{ x: number; y: number; visibility?: number }>>,
    connections: ReadonlyArray<{ start: number; end: number }>,
    detectMs: number,
  ) => {
    const h = host.get()
    const timestampMs = host.scaledNow(wallTs)
    if (!h.identity.locked && screenPoses.length > 0) h.identity.lock(screenPoses)
    const slotted = h.identity.assign(screenPoses)
    const poseList = slotted.map((p: any) => p as (typeof screenPoses)[number] | undefined)
    host.set({
      activePlayerCount: screenPoses.length,
      lastScreenPoses: screenPoses,
      lastConnections: connections,
      lastSlottedPoses: poseList.map((pose: any) => pose ?? null),
    })
    const g = host.get()
    if (g.partyHold || g.partyCtrl || g.catalogHold || g.catalogApi) {
      if (g.catalogApi) {
        const done = g.catalogApi.tick(g.lastSlottedPoses, timestampMs)
        renderActivityHud(host.$('player-cards'), [...g.catalogApi.hud()])
        if (done) void host.finishCatalog()
      }
      return
    }
    if (g.identity.slotCount > g.sessionPlayerCount) host.set({ sessionPlayerCount: g.identity.slotCount })
    let countdown = g.countdown
    if (countdown.phase === 'running') {
      const prev = countdown.value
      countdown = tickCountdown(countdown, timestampMs)
      host.set({ countdown })
      if (countdown.value !== prev && countdown.phase === 'running' && countdown.value > 0) {
        host.audioBus.play('countdown')
        host.audioBus.speak(String(countdown.value))
      }
      if (countdown.phase !== 'running' && g.pendingStartAfterCountdown) {
        host.set({ pendingStartAfterCountdown: false, countdown: idleCountdown() })
        if (g.fixtureCamera) host.set({ fixtureRoundStartMs: wallTs })
        if (screenPoses.length > 0) g.identity.lock(screenPoses)
        void host.startActivity(timestampMs).then(() => {
          host.audioBus.play('fanfare')
          host.audioBus.speak('Go')
        })
      }
    }
    countdown = host.get().countdown
    if (countdown.phase !== 'running' && !g.readySession && !g.readyPending && !g.catalogApi && !g.partyCtrl) {
      g.recordingBuffer.push(
        timestampMs,
        poseList.map((pose: any) =>
          (pose ?? []).map((lm: any) => ({ x: lm.x, y: lm.y, visibility: lm.visibility })),
        ),
      )
      const stepStart = performance.now()
      const activityState = g.activity.step(g.activityState, poseList as any, timestampMs)
      host.set({ activityState })
      if (host.debugPerf) host.perf.push({ detectMs, stepMs: performance.now() - stepStart, drawMs: 0 })
      host.speakCueFromHud()
      if (g.activity.isComplete?.(activityState)) {
        void (async () => {
          host.stopLoop()
          await host.persistSessionSnapshot()
          host.openRoundSummary()
          host.updateStatus(
            'ready',
            g.demoMode
              ? 'Preview complete — not saved.'
              : 'Round complete — saved. Play again or pick another activity.',
          )
        })()
      }
    }
  }

  /** Non-blocking detect: slowDetect uses setTimeout so rAF can still paint at 60 fps. */
  const runDetect = (wallTs: number, video: HTMLVideoElement): number => {
    const h = host.get()
    const detectStart = performance.now()
    let screenPoses: Array<Array<{ x: number; y: number; visibility?: number }>>
    let connections: ReadonlyArray<{ start: number; end: number }> = POSE_CONNECTIONS

    if (h.fixtureCamera) {
      if (h.fixtureOriginMs == null) host.set({ fixtureOriginMs: wallTs })
      if (
        h.fixtureCamera.name === 'catch-bot' &&
        h.catalogApi?.phase === 'playing' &&
        h.fixtureRoundStartMs == null
      ) {
        host.set({ fixtureRoundStartMs: wallTs })
      }
      const origin = host.get().fixtureOriginMs
      const fixtureT = (wallTs - (host.get().fixtureRoundStartMs ?? origin)) * host.timeScale
      screenPoses = h.fixtureCamera.posesAt(fixtureT)
      connections = h.fixtureCamera.connections
    } else {
      const result = h.tracker!.detect(video, host.scaledNow(wallTs))
      screenPoses = (result.landmarks ?? []).map((pose: any) => mirrorLandmarksToScreen(pose))
      connections = h.tracker!.connections
    }
    const detectMs = performance.now() - detectStart
    const delay = slowDetectMs && h.fixtureCamera ? slowDetectMs : 0
    if (delay > 0) {
      window.setTimeout(() => {
        applyPoses(wallTs, screenPoses, connections, detectMs + delay)
        host.set({ detectBusy: false })
      }, delay)
      return detectMs
    }
    applyPoses(wallTs, screenPoses, connections, detectMs)
    return detectMs
  }

  const onFrame = (now: number): void => {
    const h0 = host.get()
    host.set({ rafId: requestAnimationFrame(onFrame) })
    const video = host.$('video') as HTMLVideoElement
    const canvas = host.$('overlay') as HTMLCanvasElement
    const ctx = canvas.getContext('2d')
    if (!ctx || video.readyState < 2) return
    if (!h0.fixtureCamera && !h0.tracker) return
    host.resizeOverlay()
    const gate = shouldProcessFrame({
      syntheticStream: !!h0.syntheticStream,
      videoCurrentTime: video.currentTime,
      lastVideoTime: h0.lastVideoTime,
      nowMs: now,
      lastTsMs: h0.lastTs,
      minIntervalMs: h0.fixtureCamera ? FIXTURE_STREAM_INTERVAL_MS : DEMO_STREAM_INTERVAL_MS,
    })
    host.set({ lastVideoTime: gate.nextLastVideoTime })
    if (gate.process && !h0.detectBusy) {
      host.set({ detectBusy: true })
      const wallTs = Math.max(now, h0.lastTs + 1)
      host.set({ lastTs: wallTs })
      const delay = slowDetectMs && h0.fixtureCamera ? slowDetectMs : 0
      runDetect(wallTs, video)
      // Async slowDetect clears detectBusy itself when the timeout fires.
      if (!delay) host.set({ detectBusy: false })
    }
    const h = host.get()
    const screenPoses = h.lastScreenPoses
    const connections = h.lastConnections
    const poseList = h.lastSlottedPoses
    const hideSkeleton = !!(h.catalogApi?.hideSkeleton)
    const timestampMs = host.scaledNow(now)
    const drawSkel = () => {
      if (!screenPoses.length) return
      drawSkeletons(ctx, canvas.width, canvas.height, screenPoses as any, [...connections])
    }
    if (h.partyHold || h.partyCtrl || h.catalogHold || h.catalogApi) {
      if (!hideSkeleton) drawSkel()
      else ctx.clearRect(0, 0, canvas.width, canvas.height)
      if (h.partyCtrl && screenPoses.length) {
        h.partyCtrl.onFrame(poseList, timestampMs, { ctx, w: canvas.width, h: canvas.height })
        renderActivityHud(host.$('player-cards'), h.partyCtrl.hud())
      } else if (h.catalogApi) {
        h.catalogApi.draw({ ctx, w: canvas.width, h: canvas.height }, timestampMs)
        renderActivityHud(host.$('player-cards'), [...h.catalogApi.hud()])
      }
    } else if (h.readySession || h.readyPending) {
      drawSkel()
      if (h.readySession) {
        const done = h.readySession.onFrame({
          ctx,
          width: canvas.width,
          height: canvas.height,
          video,
          nowMs: performance.now(),
          poses: poseList as any,
          isFixture: !!h.fixtureCamera,
        })
        if (done) {
          host.set({
            sessionBaseline: h.readySession.getState()?.baseline ?? h.sessionBaseline,
          })
          h.readySession.destroy()
          host.set({ readySession: null })
          host.beginCountdownThenActivity()
        }
      }
      host.syncHud()
    } else if (h.countdown.phase === 'running') {
      drawSkel()
      const label = countdownLabel(h.countdown)
      if (label) drawCountdownOverlay(ctx, canvas.width, canvas.height, label)
      host.syncHud()
    } else {
      drawSkel()
      const drawStart = performance.now()
      h.activity.draw?.(ctx, h.activityState, canvas.width, canvas.height)
      if (host.debugPerf) host.perf.push({ detectMs: 0, stepMs: 0, drawMs: performance.now() - drawStart })
      const framing = checkFraming(poseList[0] ?? undefined)
      if (framing.message && !framing.ok) {
        drawFramingBanner(ctx, canvas.width, canvas.height, framing.message)
      }
      host.syncHud()
    }
    let fpsFrames = h.fpsFrames + 1
    let fpsWindowStart = h.fpsWindowStart
    let fps = h.fps
    if (!fpsWindowStart) fpsWindowStart = now
    if (now - fpsWindowStart >= 1000) {
      fps = fpsFrames
      fpsFrames = 0
      fpsWindowStart = now
      host.$('fps').textContent = `FPS ${fps}`
      ;(window as unknown as { __movenestFps?: number }).__movenestFps = fps
    }
    host.set({ fpsFrames, fpsWindowStart, fps })
  }

  return { runDetect, onFrame }
}
