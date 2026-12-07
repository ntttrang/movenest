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
import { drawSkeletons } from './pose/drawSkeleton'
import { createPoseTracker, type PoseTracker } from './pose/landmarker'
import {
  ApiRecordingStore,
  ApiSessionStore,
  LocalRecordingStore,
  LocalSessionStore,
  RecordingBuffer,
  loadRuntimeConfig,
  isCloudConfigured,
  type RecordingStore,
  type RuntimeConfig,
  type SessionStore,
} from './storage'
import { createAuthClient, type AuthClient, type AuthSession } from './auth/cognito'
import { getActivity, type ActivityChoice } from './activities/registry'
import type { ActivityModule } from './activities/types'
import {
  activityHint,
  mountShell,
  parseActivityChoice,
  renderActivityHud,
  renderStatus,
} from './ui/render'
import { renderHistory, renderLeaderboard } from './ui/history'
import { mountReplayModal } from './ui/replay'
import {
  renderCoachError,
  renderCoachReport,
  renderPlanLab,
} from './ui/coach'
import {
  CoachApiError,
  requestCoachReport,
  requestPlanLab,
  waitForCoachReport,
  waitForPlanLab,
} from './api/coachClient'

const MAX_PLAYERS = 2
const DEMO_IMAGE = '/sample-pose.jpg'

let store: SessionStore = new LocalSessionStore()
let recordings: RecordingStore = new LocalRecordingStore()
let config: RuntimeConfig
let auth: AuthClient
let authSession: AuthSession | null = null
let replayModal: ReturnType<typeof mountReplayModal> | null = null
const recordingBuffer = new RecordingBuffer()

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

let activityChoice: ActivityChoice = { id: 'squat' }
let activity: ActivityModule<unknown> = getActivity(activityChoice)
let activityState: unknown = activity.init(1, performance.now())
let sessionStartedAt: string | null = null
let activePlayerCount = 0
let saving = false

function $(id: string): HTMLElement {
  const el = document.getElementById(id)
  if (!el) throw new Error(`Missing #${id}`)
  return el
}

function setBusy(busy: boolean): void {
  ;($('btn-start') as HTMLButtonElement).disabled = busy
  ;($('btn-demo') as HTMLButtonElement).disabled = busy
}

function modeLabel(): string {
  if (authSession) return `Signed in · ${authSession.email || 'family'}`
  if (isCloudConfigured(config)) return 'Cloud ready · guest until sign-in'
  return 'Guest · local only'
}

function syncHud(): void {
  renderActivityHud($('player-cards'), activity.hud(activityState))
  ;($('btn-reset') as HTMLButtonElement).disabled = cameraStatus !== 'ready'
  const mode = $('mode-badge')
  if (mode) mode.textContent = modeLabel()
}

async function refreshLists(): Promise<void> {
  const period = ($('lb-period') as HTMLSelectElement).value as 'week' | 'all'
  const act = ($('lb-activity') as HTMLSelectElement).value as
    | 'squat'
    | 'targets'
    | 'yoga'
    | 'dodge'
  await Promise.all([
    renderHistory($('history'), store, {
      recordings,
      onReplay: (session) => {
        void (async () => {
          const recording = await recordings.get(session.id)
          if (!recording || !replayModal) return
          replayModal.open(`${formatActivityShort(session)} · ${session.playerId}`, recording)
        })()
      },
    }),
    renderLeaderboard($('leaderboard'), store, period, act),
  ])
}

function formatActivityShort(s: { activity: SessionResult['activity'] }): string {
  if (s.activity.kind === 'yoga') return `Yoga ${s.activity.pose}`
  return s.activity.kind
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

function playerCountForInit(): number {
  return Math.max(1, Math.min(MAX_PLAYERS, activePlayerCount || 1))
}

function startActivity(nowMs = performance.now()): void {
  activity = getActivity(activityChoice)
  activityState = activity.init(playerCountForInit(), nowMs)
  sessionStartedAt = new Date().toISOString()
  recordingBuffer.reset()
  $('activity-hint').textContent = activityHint(activityChoice)
  syncHud()
}

async function persistSessionSnapshot(): Promise<void> {
  if (!sessionStartedAt || saving) return
  saving = true
  try {
    const endedAt = new Date().toISOString()
    const snapshot = recordingBuffer.isEmpty() ? null : recordingBuffer.snapshot()
    const saves: Promise<void>[] = []
    const n = Math.max(1, Math.min(MAX_PLAYERS, activePlayerCount || 1))
    for (let i = 0; i < n; i++) {
      const score = activity.result(activityState, i)
      if (!score) continue
      const record: SessionResult = {
        id: asSessionId(ulid()),
        playerId: asPlayerId(`player-${i + 1}`),
        activity: activity.activityFor(activityState, i),
        score,
        startedAt: sessionStartedAt,
        endedAt,
      }
      saves.push(
        (async () => {
          await store.save(record)
          if (snapshot) {
            try {
              await recordings.save(record.id, snapshot)
            } catch (err) {
              console.warn('recording save failed', err)
            }
          }
        })(),
      )
    }
    await Promise.all(saves)
    recordingBuffer.reset()
    await refreshLists()
  } finally {
    saving = false
  }
}

async function resetActivity(save = false): Promise<void> {
  if (save) await persistSessionSnapshot()
  startActivity()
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
  recordingBuffer.push(
    timestampMs,
    poses.map((pose) =>
      pose.map((lm) => ({
        x: lm.x,
        y: lm.y,
        visibility: lm.visibility,
      })),
    ),
  )

  drawSkeletons(ctx, canvas.width, canvas.height, poses, tracker.connections)
  activityState = activity.step(activityState, poses, timestampMs)
  activity.draw?.(ctx, activityState, canvas.width, canvas.height)

  fpsFrames += 1
  if (!fpsWindowStart) fpsWindowStart = now
  if (now - fpsWindowStart >= 1000) {
    fps = fpsFrames
    fpsFrames = 0
    fpsWindowStart = now
    $('fps').textContent = `FPS ${fps}`
  }

  syncHud()

  if (activity.isComplete?.(activityState)) {
    void (async () => {
      stopLoop()
      await persistSessionSnapshot()
      updateStatus('ready', 'Round complete — saved. Start camera or demo to play again.')
    })()
  }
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
  startActivity()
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
    await bindStream(demo.stream, demo.stop)
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Demo failed'
    updateStatus('error', message)
  } finally {
    setBusy(false)
  }
}

function applyAuthSession(session: AuthSession | null): void {
  authSession = session
  const signOutBtn = $('btn-signout') as HTMLButtonElement
  const signInBtn = $('btn-signin') as HTMLButtonElement
  const signUpBtn = $('btn-signup') as HTMLButtonElement
  const demoBtn = $('btn-demo-login') as HTMLButtonElement
  if (session && isCloudConfigured(config)) {
    const getToken = async () => session.idToken
    store = new ApiSessionStore(config.apiBaseUrl, getToken)
    recordings = new ApiRecordingStore(config.apiBaseUrl, getToken)
    signOutBtn.hidden = false
    signInBtn.hidden = true
    signUpBtn.hidden = true
    demoBtn.hidden = true
  } else {
    store = new LocalSessionStore()
    recordings = new LocalRecordingStore()
    signOutBtn.hidden = true
    signInBtn.hidden = false
    signUpBtn.hidden = false
    demoBtn.hidden = false
  }
  syncHud()
  void refreshLists()
}

function setAuthStatus(msg: string): void {
  $('auth-status').textContent = msg
}

function setCoachStatus(msg: string): void {
  $('coach-status').textContent = msg
}

function coachPlayerId(): string {
  return asPlayerId('player-1')
}

async function runCoach(): Promise<void> {
  const resultEl = $('coach-result')
  if (!authSession || !isCloudConfigured(config)) {
    setCoachStatus('Sign in after deploy to request a coach report.')
    renderCoachError(
      resultEl,
      'Coach needs Cognito + API. Guest mode keeps playing locally — see docs/SETUP-AWS.md.',
    )
    return
  }
  const btn = $('btn-coach') as HTMLButtonElement
  btn.disabled = true
  setCoachStatus('Requesting report…')
  resultEl.innerHTML = ''
  try {
    const getToken = async () => authSession?.idToken ?? null
    const jobId = await requestCoachReport(
      config.apiBaseUrl,
      getToken,
      coachPlayerId(),
    )
    setCoachStatus(`Job ${jobId.slice(0, 8)}… polling`)
    const report = await waitForCoachReport(config.apiBaseUrl, getToken, jobId)
    setCoachStatus('Report ready')
    renderCoachReport(resultEl, report)
  } catch (err) {
    const message =
      err instanceof CoachApiError
        ? err.message
        : err instanceof Error
          ? err.message
          : 'Coach failed'
    setCoachStatus('')
    renderCoachError(resultEl, message)
  } finally {
    btn.disabled = false
  }
}

async function runPlanLab(): Promise<void> {
  const resultEl = $('coach-result')
  if (!authSession || !isCloudConfigured(config)) {
    setCoachStatus('Sign in after deploy to run Plan Lab.')
    renderCoachError(
      resultEl,
      'Plan Lab needs Cognito + API. Available after AWS deploy.',
    )
    return
  }
  const btn = $('btn-plan-lab') as HTMLButtonElement
  btn.disabled = true
  setCoachStatus('Plan Lab generating…')
  resultEl.innerHTML = ''
  try {
    const getToken = async () => authSession?.idToken ?? null
    const jobId = await requestPlanLab(
      config.apiBaseUrl,
      getToken,
      coachPlayerId(),
    )
    setCoachStatus(`Job ${jobId.slice(0, 8)}… polling`)
    const result = await waitForPlanLab(config.apiBaseUrl, getToken, jobId)
    setCoachStatus('Plan Lab ready')
    renderPlanLab(resultEl, result)
  } catch (err) {
    const message =
      err instanceof CoachApiError
        ? err.message
        : err instanceof Error
          ? err.message
          : 'Plan Lab failed'
    setCoachStatus('')
    renderCoachError(resultEl, message)
  } finally {
    btn.disabled = false
  }
}

async function boot(): Promise<void> {
  const root = document.querySelector<HTMLElement>('#app')
  if (!root) throw new Error('#app missing')
  mountShell(root)

  config = await loadRuntimeConfig()
  auth = createAuthClient(config)
  store = new LocalSessionStore()
  recordings = new LocalRecordingStore()
  replayModal = mountReplayModal(root)

  const authPanel = $('auth-panel')
  authPanel.hidden = false
  const authHint = $('auth-hint')
  authHint.textContent = isCloudConfigured(config)
    ? (config.demoFamilyHint ??
      'Sign in to sync sessions and unlock the AI coach.')
    : 'Local guest mode. After AWS deploy, /config.json enables Cognito sign-in (docs/SETUP-AWS.md).'

  applyAuthSession(await auth.currentSession())

  $('auth-form').addEventListener('submit', (e) => {
    e.preventDefault()
    void (async () => {
      const email = ($('auth-email') as HTMLInputElement).value.trim()
      const password = ($('auth-password') as HTMLInputElement).value
      try {
        setAuthStatus('Signing in…')
        const session = await auth.signIn(email, password)
        applyAuthSession(session)
        setAuthStatus('Signed in.')
      } catch (err) {
        setAuthStatus(err instanceof Error ? err.message : 'Sign-in failed')
      }
    })()
  })

  $('btn-signup').addEventListener('click', () => {
    void (async () => {
      const email = ($('auth-email') as HTMLInputElement).value.trim()
      const password = ($('auth-password') as HTMLInputElement).value
      try {
        setAuthStatus('Creating family…')
        const { needsConfirmation } = await auth.signUp(email, password)
        setAuthStatus(
          needsConfirmation
            ? 'Check your email for a confirmation code, then sign in.'
            : 'Account created — you can sign in.',
        )
      } catch (err) {
        setAuthStatus(err instanceof Error ? err.message : 'Sign-up failed')
      }
    })()
  })

  $('btn-demo-login').addEventListener('click', () => {
    void (async () => {
      const email = ($('auth-email') as HTMLInputElement).value.trim()
      const password = ($('auth-password') as HTMLInputElement).value
      try {
        setAuthStatus('Signing in as demo family…')
        const session = await auth.signInDemo(email, password)
        applyAuthSession(session)
        setAuthStatus('Demo family signed in.')
      } catch (err) {
        setAuthStatus(
          err instanceof Error
            ? err.message
            : 'Demo login failed. Credentials are in SSM after deploy.',
        )
      }
    })()
  })

  $('btn-signout').addEventListener('click', () => {
    void (async () => {
      await auth.signOut()
      applyAuthSession(null)
      setAuthStatus('Signed out — back to guest mode.')
    })()
  })

  $('activity-select').addEventListener('change', (e) => {
    const value = (e.target as HTMLSelectElement).value
    activityChoice = parseActivityChoice(value)
    void resetActivity(cameraStatus === 'ready')
  })

  $('lb-period').addEventListener('change', () => void refreshLists())
  $('lb-activity').addEventListener('change', () => void refreshLists())
  $('btn-refresh-history').addEventListener('click', () => void refreshLists())
  $('btn-coach').addEventListener('click', () => void runCoach())
  $('btn-plan-lab').addEventListener('click', () => void runPlanLab())

  updateStatus('idle')
  startActivity()
  await refreshLists()

  $('btn-start').addEventListener('click', () => void startCamera())
  $('btn-demo').addEventListener('click', () => void startDemo())
  $('btn-reset').addEventListener('click', () => void resetActivity(true))

  window.addEventListener('beforeunload', () => {
    void persistSessionSnapshot()
    stopLoop()
    tracker?.close()
    stopStream(mediaStream)
    stopDemo?.()
  })
}

void boot()
