import './style.css'
import {
  CameraError,
  createImageDemoStream,
  requestWebcam,
  stopStream,
  type CameraStatus,
} from './camera/webcam'
import {
  createSquatCounterState,
  resetSquatCounter,
  updateSquatCounter,
  type SquatCounterState,
} from './logic/squatCounter'
import { drawSkeletons } from './pose/drawSkeleton'
import { createPoseTracker, type PoseTracker } from './pose/landmarker'
import {
  LocalStorageSessionStore,
  type LandmarkSample,
  type SessionRecord,
} from './storage'
import {
  mountShell,
  playersFromStates,
  renderPlayers,
  renderStatus,
} from './ui/render'

const MAX_PLAYERS = 2
const SAMPLE_INTERVAL_MS = 500
const DEMO_IMAGE = '/sample-pose.jpg'

const store = new LocalStorageSessionStore()

let cameraStatus: CameraStatus = 'idle'
let mediaStream: MediaStream | null = null
let stopDemo: (() => void) | null = null
let tracker: PoseTracker | null = null
let rafId = 0
let lastVideoTime = -1
let lastTs = 0
let fps = 0
let fpsFrames = 0
let fpsWindowStart = 0

let playerStates: SquatCounterState[] = [
  createSquatCounterState(),
  createSquatCounterState(),
]
let sessionStartedAt: string | null = null
let sessionSamples: LandmarkSample[] = []
let lastSampleAt = 0
let activePlayerCount = 0

function $(id: string): HTMLElement {
  const el = document.getElementById(id)
  if (!el) throw new Error(`Missing #${id}`)
  return el
}

function setBusy(busy: boolean): void {
  ;($('btn-start') as HTMLButtonElement).disabled = busy
  ;($('btn-demo') as HTMLButtonElement).disabled = busy
}

function syncHud(): void {
  const visible = playerStates.slice(0, Math.max(1, activePlayerCount))
  renderPlayers($('player-cards'), playersFromStates(visible))
  ;($('btn-reset') as HTMLButtonElement).disabled = cameraStatus !== 'ready'
}

function updateStatus(status: CameraStatus, detail?: string): void {
  cameraStatus = status
  renderStatus($('status'), status, detail)
  syncHud()
}

function resizeOverlay(): void {
  const video = $('video') as HTMLVideoElement
  const canvas = $('overlay') as HTMLCanvasElement
  const w = video.videoWidth || 1280
  const h = video.videoHeight || 720
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w
    canvas.height = h
  }
}

async function ensureTracker(): Promise<PoseTracker> {
  if (tracker) return tracker
  tracker = await createPoseTracker(MAX_PLAYERS)
  return tracker
}

async function persistSessionSnapshot(): Promise<void> {
  if (!sessionStartedAt) return
  const endedAt = new Date().toISOString()
  const saves: Promise<void>[] = []
  for (let i = 0; i < MAX_PLAYERS; i++) {
    const reps = playerStates[i]?.reps ?? 0
    if (reps === 0 && activePlayerCount === 0) continue
    if (i >= Math.max(activePlayerCount, 1) && reps === 0) continue
    const record: SessionRecord = {
      id: crypto.randomUUID(),
      player: `player-${i + 1}`,
      exercise: 'squat',
      reps,
      startedAt: sessionStartedAt,
      endedAt,
      landmarksSample: sessionSamples.length ? sessionSamples : undefined,
    }
    saves.push(store.save(record))
  }
  await Promise.all(saves)
}

function resetPlayers(save = false): void {
  if (save) {
    void persistSessionSnapshot()
  }
  playerStates = [resetSquatCounter(), resetSquatCounter()]
  sessionStartedAt = new Date().toISOString()
  sessionSamples = []
  lastSampleAt = 0
  syncHud()
}

function onFrame(now: number): void {
  rafId = requestAnimationFrame(onFrame)
  const video = $('video') as HTMLVideoElement
  const canvas = $('overlay') as HTMLCanvasElement
  const ctx = canvas.getContext('2d')
  if (!tracker || !ctx || video.readyState < 2) return

  if (video.currentTime === lastVideoTime) return
  lastVideoTime = video.currentTime
  resizeOverlay()

  // Monotonic timestamps required by MediaPipe VIDEO mode.
  const timestampMs = Math.max(now, lastTs + 1)
  lastTs = timestampMs

  const result = tracker.detect(video, timestampMs)
  const poses = result.landmarks ?? []
  activePlayerCount = poses.length

  drawSkeletons(ctx, canvas.width, canvas.height, poses, tracker.connections)

  for (let i = 0; i < MAX_PLAYERS; i++) {
    const landmarks = poses[i] ?? null
    playerStates[i] = updateSquatCounter(
      playerStates[i] ?? createSquatCounterState(),
      landmarks,
      timestampMs,
    )
  }

  if (
    poses.length > 0 &&
    timestampMs - lastSampleAt >= SAMPLE_INTERVAL_MS &&
    sessionSamples.length < 120
  ) {
    sessionSamples.push({
      t: sessionStartedAt
        ? timestampMs - Date.parse(sessionStartedAt)
        : timestampMs,
      poses: poses.map((pose) =>
        pose.map((lm) => ({
          x: lm.x,
          y: lm.y,
          z: lm.z,
          visibility: lm.visibility,
        })),
      ),
    })
    lastSampleAt = timestampMs
  }

  fpsFrames += 1
  if (!fpsWindowStart) fpsWindowStart = now
  if (now - fpsWindowStart >= 1000) {
    fps = fpsFrames
    fpsFrames = 0
    fpsWindowStart = now
    $('fps').textContent = `FPS ${fps}`
  }

  syncHud()
}

async function bindStream(
  stream: MediaStream,
  stopSource: (() => void) | null = null,
): Promise<void> {
  stopLoop()
  stopStream(mediaStream)
  stopDemo?.()
  stopDemo = stopSource
  mediaStream = stream

  const video = $('video') as HTMLVideoElement
  video.srcObject = stream
  await video.play()

  await ensureTracker()
  sessionStartedAt = new Date().toISOString()
  sessionSamples = []
  lastVideoTime = -1
  lastTs = 0
  updateStatus('ready')
  rafId = requestAnimationFrame(onFrame)
}

function stopLoop(): void {
  if (rafId) cancelAnimationFrame(rafId)
  rafId = 0
}

async function startCamera(): Promise<void> {
  setBusy(true)
  updateStatus('requesting')
  try {
    const { stream } = await requestWebcam()
    playerStates = [resetSquatCounter(), resetSquatCounter()]
    await bindStream(stream)
  } catch (err) {
    const status =
      err instanceof CameraError ? err.status : ('error' as const)
    const message = err instanceof Error ? err.message : 'Camera failed'
    updateStatus(status, message)
  } finally {
    setBusy(false)
  }
}

async function startDemo(): Promise<void> {
  setBusy(true)
  updateStatus('requesting', 'Loading demo pose…')
  try {
    const demo = await createImageDemoStream(DEMO_IMAGE)
    playerStates = [resetSquatCounter(), resetSquatCounter()]
    await bindStream(demo.stream, demo.stop)
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Demo failed'
    updateStatus('error', message)
  } finally {
    setBusy(false)
  }
}

function boot(): void {
  const root = document.querySelector<HTMLElement>('#app')
  if (!root) throw new Error('#app missing')
  mountShell(root)
  updateStatus('idle')
  syncHud()

  $('btn-start').addEventListener('click', () => void startCamera())
  $('btn-demo').addEventListener('click', () => void startDemo())
  $('btn-reset').addEventListener('click', () => resetPlayers(true))

  window.addEventListener('beforeunload', () => {
    void persistSessionSnapshot()
    stopLoop()
    tracker?.close()
    stopStream(mediaStream)
    stopDemo?.()
  })
}

boot()
