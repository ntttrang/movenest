import './style.css'
import {
  asPlayerId,
  asSessionId,
  ulid,
  type SessionResult,
} from '@movenest/shared'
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
  LocalSessionStore,
  loadRuntimeConfig,
  type SessionStore,
} from './storage'
import {
  mountShell,
  playersFromStates,
  renderPlayers,
  renderStatus,
} from './ui/render'

const MAX_PLAYERS = 2
const DEMO_IMAGE = '/sample-pose.jpg'

let store: SessionStore = new LocalSessionStore()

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
let activePlayerCount = 0
let cloudReady = false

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
  const mode = $('mode-badge')
  if (mode) {
    mode.textContent = cloudReady ? 'Cloud ready (guest until sign-in)' : 'Guest · local only'
  }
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
    const record: SessionResult = {
      id: asSessionId(ulid()),
      playerId: asPlayerId(`player-${i + 1}`),
      activity: { kind: 'squat' },
      score: { kind: 'reps', reps },
      startedAt: sessionStartedAt,
      endedAt,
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
    const status = err instanceof CameraError ? err.status : ('error' as const)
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

async function boot(): Promise<void> {
  const root = document.querySelector<HTMLElement>('#app')
  if (!root) throw new Error('#app missing')
  mountShell(root)

  const config = await loadRuntimeConfig()
  cloudReady = Boolean(config.apiBaseUrl)
  // Guest mode always starts with LocalSessionStore.
  // ApiSessionStore is swapped in after Cognito sign-in (auth module).
  store = new LocalSessionStore()

  const authPanel = $('auth-panel')
  authPanel.hidden = false
  const authHint = $('auth-hint')
  authHint.textContent = cloudReady
    ? (config.demoFamilyHint ?? 'Sign in to sync sessions to AWS.')
    : 'Local guest mode. After AWS deploy, /config.json enables cloud sign-in (docs/SETUP-AWS.md).'
  const authStatus = $('auth-status')
  const setAuthStatus = (msg: string) => {
    authStatus.textContent = msg
  }
  $('auth-form').addEventListener('submit', (e) => {
    e.preventDefault()
    setAuthStatus(
      cloudReady
        ? 'Cognito adapter not linked in this build yet — use the AWS console smoke steps in docs/SETUP-AWS.md, or wait for the Amplify Auth wiring PR.'
        : 'Cloud auth is not configured. Deploy the backend first.',
    )
  })
  $('btn-signup').addEventListener('click', () => {
    setAuthStatus('Sign-up uses Cognito after deploy. See docs/SETUP-AWS.md.')
  })
  $('btn-demo-login').addEventListener('click', () => {
    setAuthStatus(
      'Demo family credentials live in SSM /movenest/demo-family after deploy — never in git.',
    )
  })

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

void boot()
