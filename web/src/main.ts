import './style.css'
import {
  ACTIVITY_CATALOG,
  activityKey,
  asPlayerId,
  asSessionId,
  POSE_CONNECTIONS,
  ulid,
  type Player,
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
  createFixtureCamera,
  parseFixtureCameraParam,
  parseTimeScale,
  type FixtureCamera,
} from './camera/fixture'
import { drawSkeletons } from './pose/drawSkeleton'
import type { PoseTracker } from './pose/landmarker'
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
import {
  getActivity,
  loadActivity,
  prefetchAllActivities,
  type ActivityChoice,
} from './activities/registry'
import type { ActivityModule } from './activities/types'
import {
  activityHint,
  hideRoundSummary,
  mountShell,
  parseActivityChoice,
  renderActivityHud,
  renderPlayerSelect,
  renderStatus,
  setBigScreenMode,
  showRoundSummary,
  type LeaderboardActivityValue,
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
import {
  createPlayer,
  ensureDefaultPlayers,
} from './api/playersClient'
import { audioBus } from './engine/audio'
import { mirrorLandmarksToScreen } from './engine/body'
import {
  countdownLabel,
  createCountdown,
  idleCountdown,
  tickCountdown,
  type CountdownState,
} from './engine/countdown'
import { drawCountdownOverlay, drawFramingBanner } from './engine/draw'
import { createIdentityTracker } from './engine/identity'
import { checkFraming } from './engine/landmarks'
import { PerfMonitor } from './engine/perf'

const MAX_PLAYERS = 2
const DEMO_IMAGE = '/sample-pose.jpg'
const ACTIVITY_HOTKEYS: ActivityChoice[] = [
  { id: 'squat' },
  { id: 'targets' },
  { id: 'yoga', pose: 'tree' },
  { id: 'yoga', pose: 'warrior2' },
  { id: 'yoga', pose: 'chair' },
  { id: 'dodge' },
]

const searchParams = new URLSearchParams(location.search)
const fixtureName = parseFixtureCameraParam(location.search)
const timeScale = parseTimeScale(location.search)
const debugParam = searchParams.get('debug') ?? ''
const debugPerf = debugParam.includes('perf')
const debugRecord = debugParam.includes('record') || debugParam === 'record'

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
let fixtureCamera: FixtureCamera | null = null
let fixtureOriginMs: number | null = null
/** Wall-clock start of the current round; fixtures replay from their first frame at Go. */
let fixtureRoundStartMs: number | null = null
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
/** Max players observed during the current round (survives brief dropouts). */
let sessionPlayerCount = 1
let saving = false
let familyPlayers: Player[] = []
let activePlayerId: string | null = null
let guestPlayerIds = [asPlayerId('player-1'), asPlayerId('player-2')]
let countdown: CountdownState = idleCountdown()
let pendingStartAfterCountdown = false
let lastSpokenCue = ''
let bigScreen = false
let appRoot: HTMLElement | null = null
const identity = createIdentityTracker(MAX_PLAYERS)
const perf = new PerfMonitor()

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
  if (fixtureCamera) return `Fixture · ${fixtureCamera.name}${timeScale !== 1 ? ` · ×${timeScale}` : ''}`
  if (authSession) return `Signed in · ${authSession.email || 'family'}`
  if (isCloudConfigured(config)) return 'Cloud ready · guest until sign-in'
  return 'Guest · local only'
}

function syncMuteButton(): void {
  const btn = $('btn-mute') as HTMLButtonElement
  const muted = audioBus.isMuted()
  btn.textContent = muted ? 'Sound off' : 'Sound on'
  btn.setAttribute('aria-pressed', muted ? 'true' : 'false')
}

function syncHud(): void {
  renderActivityHud($('player-cards'), activity.hud(activityState))
  ;($('btn-reset') as HTMLButtonElement).disabled = cameraStatus !== 'ready'
  const mode = $('mode-badge')
  if (mode) mode.textContent = modeLabel()
  syncDownloadButton()
}

function syncDownloadButton(): void {
  const btn = $('btn-download-landmarks') as HTMLButtonElement
  btn.hidden = !debugRecord
  btn.disabled = recordingBuffer.isEmpty()
}

function downloadRecordingSnapshot(): void {
  if (recordingBuffer.isEmpty()) return
  const snapshot = recordingBuffer.snapshot()
  const blob = new Blob([JSON.stringify(snapshot, null, 2)], {
    type: 'application/json',
  })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `movenest-landmarks-${Date.now()}.json`
  a.click()
  URL.revokeObjectURL(url)
}

async function freshIdToken(): Promise<string | null> {
  const session = await auth.currentSession()
  if (session) {
    authSession = session
    return session.idToken
  }
  return authSession?.idToken ?? null
}

async function refreshLists(): Promise<void> {
  const period = ($('lb-period') as HTMLSelectElement).value as 'week' | 'all'
  const act = ($('lb-activity') as HTMLSelectElement).value as LeaderboardActivityValue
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
  const key = activityKey(s.activity)
  return ACTIVITY_CATALOG[key]?.title ?? (s.activity.kind === 'yoga' ? `Yoga ${s.activity.pose}` : s.activity.kind)
}

function updateStatus(status: CameraStatus, detail?: string): void {
  cameraStatus = status
  renderStatus($('status'), status, detail)
  syncHud()
}

function resizeOverlay(): void {
  const video = $('video') as HTMLVideoElement
  const canvas = $('overlay') as HTMLCanvasElement
  const w = video.videoWidth || 640
  const h = video.videoHeight || 360
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w
    canvas.height = h
  }
}

async function ensureTracker(): Promise<PoseTracker | null> {
  if (fixtureCamera) return null
  if (tracker) return tracker
  const { createPoseTracker } = await import('./pose/landmarker')
  tracker = await createPoseTracker(MAX_PLAYERS)
  return tracker
}

function playerIdForIndex(index: number): ReturnType<typeof asPlayerId> {
  if (authSession && familyPlayers.length > 0) {
    if (index === 0 && activePlayerId) {
      return asPlayerId(activePlayerId)
    }
    const other = familyPlayers.find((p) => p.id !== activePlayerId)
    if (index === 1 && other) return asPlayerId(other.id)
    const fallback = familyPlayers[Math.min(index, familyPlayers.length - 1)]
    if (fallback) return asPlayerId(fallback.id)
  }
  return guestPlayerIds[Math.min(index, guestPlayerIds.length - 1)]!
}

function beginCountdownThenActivity(): void {
  const wall = performance.now()
  if (fixtureCamera && fixtureOriginMs == null) fixtureOriginMs = wall
  countdown = createCountdown(scaledNow(wall), 3)
  pendingStartAfterCountdown = true
  audioBus.play('countdown')
  audioBus.speak('Three')
}

async function startActivity(nowMs = performance.now()): Promise<void> {
  activity = await loadActivity(activityChoice)
  // Slots lock at round start (roadmap PR 2.1): never shrink mid-round on save.
  const slots = Math.max(1, Math.min(MAX_PLAYERS, identity.slotCount || activePlayerCount || 1))
  sessionPlayerCount = slots
  activityState = activity.init(slots, nowMs)
  sessionStartedAt = new Date().toISOString()
  recordingBuffer.reset()
  $('activity-hint').textContent = activityHint(activityChoice)
  lastSpokenCue = ''
  syncHud()
}

async function persistSessionSnapshot(opts?: { keepalive?: boolean }): Promise<void> {
  if (!sessionStartedAt || saving) return
  saving = true
  try {
    const endedAt = new Date().toISOString()
    const snapshot = recordingBuffer.isEmpty() ? null : recordingBuffer.snapshot()
    const saves: Promise<void>[] = []
    const n = Math.max(1, Math.min(MAX_PLAYERS, sessionPlayerCount || activePlayerCount || 1))
    for (let i = 0; i < n; i++) {
      const score = activity.result(activityState, i)
      if (!score) continue
      const record: SessionResult = {
        id: asSessionId(ulid()),
        playerId: playerIdForIndex(i),
        activity: activity.activityFor(activityState, i),
        score,
        startedAt: sessionStartedAt,
        endedAt,
      }
      saves.push(
        (async () => {
          await store.save(record, { keepalive: opts?.keepalive })
          if (snapshot && !opts?.keepalive) {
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
    sessionStartedAt = null
    if (debugRecord && snapshot && !opts?.keepalive) {
      downloadRecordingSnapshot()
    }
    recordingBuffer.reset()
    if (!opts?.keepalive) await refreshLists()
  } finally {
    saving = false
    syncDownloadButton()
  }
}

function openRoundSummary(): void {
  if (!appRoot) return
  const hud = activity.hud(activityState)
  showRoundSummary(
    appRoot,
    hud.map((h) => ({
      label: h.label,
      primary: h.primary,
      detail: h.detail,
      color: h.color,
    })),
  )
  audioBus.play('fanfare')
}

async function resetActivity(save = false): Promise<void> {
  if (save) await persistSessionSnapshot()
  hideRoundSummary(appRoot ?? document.body)
  beginCountdownThenActivity()
  if (!rafId && cameraStatus === 'ready' && mediaStream) {
    rafId = requestAnimationFrame(onFrame)
  }
}

function speakCueFromHud(): void {
  const hud = activity.hud(activityState)
  const cue = hud[0]?.cue ?? ''
  if (!cue || cue === lastSpokenCue) return
  if (
    cue === 'Go lower' ||
    cue === 'Good rep!' ||
    cue === 'Hold…' ||
    cue === 'Still — hold it' ||
    cue === 'Round over!'
  ) {
    lastSpokenCue = cue
    audioBus.speak(cue)
    if (cue === 'Good rep!') audioBus.play('rep')
    if (cue === 'Hold…' || cue === 'Still — hold it') audioBus.play('hold')
  }
}

function scaledNow(wallNow: number): number {
  if (!fixtureCamera || fixtureOriginMs == null || timeScale === 1) return wallNow
  return fixtureOriginMs + (wallNow - fixtureOriginMs) * timeScale
}

function onFrame(now: number): void {
  rafId = requestAnimationFrame(onFrame)
  const video = $('video') as HTMLVideoElement
  const canvas = $('overlay') as HTMLCanvasElement
  const ctx = canvas.getContext('2d')
  if (!ctx || video.readyState < 2) return
  if (!fixtureCamera && !tracker) return

  // Fixture streams may not advance currentTime; gate on rAF instead.
  if (!fixtureCamera) {
    if (video.currentTime === lastVideoTime) return
    lastVideoTime = video.currentTime
  } else if (now - lastTs < 8) {
    // ~120 Hz cap is plenty; still allow timeScale catch-up via scaledNow
  }

  resizeOverlay()

  const wallTs = Math.max(now, lastTs + 1)
  lastTs = wallTs
  const timestampMs = scaledNow(wallTs)

  const detectStart = performance.now()
  let screenPoses: Array<Array<{ x: number; y: number; visibility?: number }>>
  let connections: ReadonlyArray<{ start: number; end: number }> = POSE_CONNECTIONS

  if (fixtureCamera) {
    if (fixtureOriginMs == null) fixtureOriginMs = wallTs
    const fixtureT = (wallTs - (fixtureRoundStartMs ?? fixtureOriginMs)) * timeScale
    // Fixture landmarks are already in screen-ish normalized space (front view).
    screenPoses = fixtureCamera.posesAt(fixtureT)
    connections = fixtureCamera.connections
  } else {
    const result = tracker!.detect(video, timestampMs)
    screenPoses = (result.landmarks ?? []).map((pose) =>
      mirrorLandmarksToScreen(pose),
    )
    connections = tracker!.connections
  }
  const detectMs = performance.now() - detectStart

  if (!identity.locked && screenPoses.length > 0) {
    identity.lock(screenPoses)
  }
  const slotted = identity.assign(screenPoses)
  // Slot-indexed poses for activities (undefined = empty slot this frame).
  const poseList = slotted.map((p) => p as (typeof screenPoses)[number] | undefined)
  activePlayerCount = screenPoses.length
  if (identity.slotCount > sessionPlayerCount) {
    sessionPlayerCount = identity.slotCount
  }

  // Countdown gate: freeze activity until Go!
  if (countdown.phase === 'running') {
    const prev = countdown.value
    // Advance countdown with scaled time so ?timeScale= speeds Ready→Go.
    countdown = tickCountdown(countdown, timestampMs)
    if (countdown.value !== prev && countdown.phase === 'running' && countdown.value > 0) {
      audioBus.play('countdown')
      audioBus.speak(String(countdown.value))
    }
    drawSkeletons(
      ctx,
      canvas.width,
      canvas.height,
      screenPoses as Parameters<typeof drawSkeletons>[3],
      [...connections],
    )
    if (countdown.phase === 'running') {
      const label = countdownLabel(countdown)
      if (label) drawCountdownOverlay(ctx, canvas.width, canvas.height, label)
      syncHud()
      return
    }
    // phase flipped to done inside tickCountdown
    if (pendingStartAfterCountdown) {
      pendingStartAfterCountdown = false
      countdown = idleCountdown()
      if (fixtureCamera) fixtureRoundStartMs = wallTs
      // Re-lock slots at the moment play starts.
      if (screenPoses.length > 0) identity.lock(screenPoses)
      void startActivity(timestampMs).then(() => {
        audioBus.play('fanfare')
        audioBus.speak('Go')
      })
    }
  }

  recordingBuffer.push(
    timestampMs,
    poseList.map((pose) =>
      (pose ?? []).map((lm) => ({
        x: lm.x,
        y: lm.y,
        visibility: lm.visibility,
      })),
    ),
  )

  drawSkeletons(
    ctx,
    canvas.width,
    canvas.height,
    screenPoses as Parameters<typeof drawSkeletons>[3],
    [...connections],
  )
  const stepStart = performance.now()
  activityState = activity.step(
    activityState,
    poseList as import('./logic/angles').LandmarkLike[][],
    timestampMs,
  )
  const stepMs = performance.now() - stepStart
  const drawStart = performance.now()
  activity.draw?.(ctx, activityState, canvas.width, canvas.height)
  const drawMs = performance.now() - drawStart
  if (debugPerf) perf.push({ detectMs, stepMs, drawMs })

  const framing = checkFraming(poseList[0])
  if (framing.message && !framing.ok) {
    drawFramingBanner(ctx, canvas.width, canvas.height, framing.message)
  }

  speakCueFromHud()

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
      openRoundSummary()
      updateStatus('ready', 'Round complete — saved. Play again or pick another activity.')
    })()
  }
}

async function bindStream(
  stream: MediaStream,
  stopSource: (() => void) | null = null,
  opts: { fixture?: FixtureCamera | null } = {},
): Promise<void> {
  stopLoop()
  stopStream(mediaStream)
  stopDemo?.()
  fixtureCamera?.stop()
  stopDemo = stopSource
  mediaStream = stream
  fixtureCamera = opts.fixture ?? null
  fixtureOriginMs = null
  fixtureRoundStartMs = null

  const video = $('video') as HTMLVideoElement
  video.srcObject = stream
  await video.play()

  await ensureTracker()
  await audioBus.resume()
  lastVideoTime = -1
  lastTs = 0
  identity.reset()
  updateStatus('ready', fixtureCamera ? `Fixture camera: ${fixtureCamera.name}` : undefined)
  beginCountdownThenActivity()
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

async function startFixture(name: string): Promise<void> {
  setBusy(true)
  updateStatus('requesting', `Loading fixture “${name}”…`)
  try {
    const fixture = createFixtureCamera(name)
    await bindStream(fixture.stream, fixture.stop, { fixture })
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Fixture failed'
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
  const playersPanel = $('players-panel')
  if (session && isCloudConfigured(config)) {
    store = new ApiSessionStore(config.apiBaseUrl, freshIdToken)
    recordings = new ApiRecordingStore(config.apiBaseUrl, freshIdToken)
    signOutBtn.hidden = false
    signInBtn.hidden = true
    signUpBtn.hidden = true
    demoBtn.hidden = true
    playersPanel.hidden = false
    void loadFamilyPlayers()
  } else {
    store = new LocalSessionStore()
    recordings = new LocalRecordingStore()
    signOutBtn.hidden = true
    signInBtn.hidden = false
    signUpBtn.hidden = false
    demoBtn.hidden = false
    playersPanel.hidden = true
    familyPlayers = []
    activePlayerId = null
  }
  syncHud()
  void refreshLists()
}

async function loadFamilyPlayers(): Promise<void> {
  if (!authSession || !isCloudConfigured(config)) return
  try {
    familyPlayers = await ensureDefaultPlayers(config.apiBaseUrl, freshIdToken, 2)
    if (!activePlayerId || !familyPlayers.some((p) => p.id === activePlayerId)) {
      activePlayerId = familyPlayers[0]?.id ?? null
    }
    renderPlayerSelect(
      $('player-select') as HTMLSelectElement,
      familyPlayers,
      activePlayerId,
    )
    $('players-status').textContent = `${familyPlayers.length} players ready`
  } catch (err) {
    $('players-status').textContent =
      err instanceof Error ? err.message : 'Could not load players'
  }
}

function setAuthStatus(msg: string): void {
  $('auth-status').textContent = msg
}

function setCoachStatus(msg: string): void {
  $('coach-status').textContent = msg
}

function coachPlayerId(): string {
  return asPlayerId(activePlayerId ?? familyPlayers[0]?.id ?? 'player-1')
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
    if (familyPlayers.length === 0) await loadFamilyPlayers()
    const jobId = await requestCoachReport(
      config.apiBaseUrl,
      freshIdToken,
      coachPlayerId(),
    )
    setCoachStatus(`Job ${jobId.slice(0, 8)}… polling`)
    const report = await waitForCoachReport(config.apiBaseUrl, freshIdToken, jobId)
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
    if (familyPlayers.length === 0) await loadFamilyPlayers()
    const jobId = await requestPlanLab(
      config.apiBaseUrl,
      freshIdToken,
      coachPlayerId(),
    )
    setCoachStatus(`Job ${jobId.slice(0, 8)}… polling`)
    const result = await waitForPlanLab(config.apiBaseUrl, freshIdToken, jobId)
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

function setConfirmUi(visible: boolean): void {
  ;($('confirm-code-label') as HTMLElement).hidden = !visible
  ;($('btn-confirm') as HTMLButtonElement).hidden = !visible
}

function toggleFullscreen(): void {
  bigScreen = !bigScreen
  setBigScreenMode(bigScreen)
  const stage = $('stage')
  if (bigScreen) {
    void stage.requestFullscreen?.().catch(() => {
      /* browsers may block; CSS big-screen still helps */
    })
  } else if (document.fullscreenElement) {
    void document.exitFullscreen()
  }
}

function selectActivity(choice: ActivityChoice): void {
  activityChoice = choice
  const select = $('activity-select') as HTMLSelectElement
  const value =
    choice.id === 'yoga' ? `yoga:${choice.pose}` : choice.id
  if (select.value !== value) select.value = value
  void (async () => {
    await loadActivity(choice)
    await resetActivity(cameraStatus === 'ready')
  })()
}

async function boot(): Promise<void> {
  const root = document.querySelector<HTMLElement>('#app')
  if (!root) throw new Error('#app missing')
  appRoot = root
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

  syncMuteButton()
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
        setConfirmUi(false)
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
        if (needsConfirmation) {
          setConfirmUi(true)
          setAuthStatus('Enter the confirmation code from your email, then Confirm.')
        } else {
          setAuthStatus('Account created — you can sign in.')
        }
      } catch (err) {
        setAuthStatus(err instanceof Error ? err.message : 'Sign-up failed')
      }
    })()
  })

  $('btn-confirm').addEventListener('click', () => {
    void (async () => {
      const email = ($('auth-email') as HTMLInputElement).value.trim()
      const code = ($('auth-confirm-code') as HTMLInputElement).value.trim()
      try {
        setAuthStatus('Confirming…')
        await auth.confirmSignUp(email, code)
        setAuthStatus('Confirmed — you can sign in.')
        setConfirmUi(false)
      } catch (err) {
        setAuthStatus(err instanceof Error ? err.message : 'Confirmation failed')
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

  $('player-select').addEventListener('change', (e) => {
    activePlayerId = (e.target as HTMLSelectElement).value
  })

  $('player-create-form').addEventListener('submit', (e) => {
    e.preventDefault()
    void (async () => {
      const name = ($('player-name') as HTMLInputElement).value.trim()
      if (!name || !authSession) return
      try {
        const player = await createPlayer(config.apiBaseUrl, freshIdToken, name)
        familyPlayers = [...familyPlayers, player]
        activePlayerId = player.id
        renderPlayerSelect(
          $('player-select') as HTMLSelectElement,
          familyPlayers,
          activePlayerId,
        )
        ;($('player-name') as HTMLInputElement).value = ''
        $('players-status').textContent = `Added ${player.name}`
      } catch (err) {
        $('players-status').textContent =
          err instanceof Error ? err.message : 'Could not add player'
      }
    })()
  })

  const activitySelect = $('activity-select') as HTMLSelectElement
  activitySelect.addEventListener('change', (e) => {
    const value = (e.target as HTMLSelectElement).value
    selectActivity(parseActivityChoice(value))
  })
  // Prefetch lazy activity chunks when the user focuses the picker.
  activitySelect.addEventListener('focus', () => {
    prefetchAllActivities()
  })
  activitySelect.addEventListener('pointerdown', () => {
    prefetchAllActivities()
  })

  $('lb-period').addEventListener('change', () => void refreshLists())
  $('lb-activity').addEventListener('change', () => void refreshLists())
  $('btn-refresh-history').addEventListener('click', () => void refreshLists())
  $('btn-coach').addEventListener('click', () => void runCoach())
  $('btn-plan-lab').addEventListener('click', () => void runPlanLab())
  $('btn-mute').addEventListener('click', () => {
    audioBus.toggleMute()
    syncMuteButton()
  })
  $('btn-fullscreen').addEventListener('click', () => toggleFullscreen())
  $('btn-download-landmarks').addEventListener('click', () => {
    downloadRecordingSnapshot()
  })
  $('btn-play-again').addEventListener('click', () => {
    hideRoundSummary(root)
    void (async () => {
      const activeFixture = fixtureCamera?.name
      if (cameraStatus === 'ready' && mediaStream) {
        beginCountdownThenActivity()
        if (!rafId) rafId = requestAnimationFrame(onFrame)
      } else if (activeFixture) {
        await startFixture(activeFixture)
      } else {
        await startDemo()
      }
    })()
  })
  $('btn-summary-close').addEventListener('click', () => hideRoundSummary(root))

  window.addEventListener('keydown', (e) => {
    const tag = (e.target as HTMLElement | null)?.tagName
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return
    if (e.code === 'Space') {
      e.preventDefault()
      if (cameraStatus === 'ready') void resetActivity(true)
      else {
        const name = fixtureCamera?.name
        if (name) void startFixture(name)
        else void startCamera()
      }
    } else if (e.key === 'f' || e.key === 'F') {
      toggleFullscreen()
    } else if (e.key === 'm' || e.key === 'M') {
      audioBus.toggleMute()
      syncMuteButton()
    } else if (e.key === 'Escape') {
      if (bigScreen) toggleFullscreen()
      hideRoundSummary(root)
    } else if (/^[1-6]$/.test(e.key)) {
      const choice = ACTIVITY_HOTKEYS[Number(e.key) - 1]
      if (choice) selectActivity(choice)
    }
  })

  document.addEventListener('fullscreenchange', () => {
    if (!document.fullscreenElement && bigScreen) {
      bigScreen = false
      setBigScreenMode(false)
    }
  })

  updateStatus('idle')
  await startActivity()
  await refreshLists()
  syncDownloadButton()

  // Idle-prefetch vision + activity chunks after first paint.
  window.setTimeout(() => {
    prefetchAllActivities()
    if (!fixtureName) void import('./pose/landmarker')
  }, 1500)

  $('btn-start').addEventListener('click', () => void startCamera())
  $('btn-demo').addEventListener('click', () => void startDemo())
  $('btn-reset').addEventListener('click', () => void resetActivity(true))

  window.addEventListener('beforeunload', () => {
    void persistSessionSnapshot({ keepalive: true })
    stopLoop()
    tracker?.close()
    stopStream(mediaStream)
    stopDemo?.()
    fixtureCamera?.stop()
  })

  if (fixtureName) {
    await startFixture(fixtureName)
  }
}

void boot()
