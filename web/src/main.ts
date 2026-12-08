import './style.css'
import {
  activityFromKey,
  activityKey,
  asPlayerId,
  asSessionId,
  perSlotRecordings,
  shouldUploadRecording,
  ulid,
  type Player,
  type SessionResult,
  type SkeletonRecording,
  type SlotRecording,
} from '@movenest/shared'
import {
  CameraError,
  createImageDemoStream,
  requestWebcam,
  stopStream,
  type CameraStatus,
} from './camera/webcam'
import {
  parseFixtureBlockMs,
  parseFixtureCameraParam,
  parseFixturePhoneQr,
  parseSlowDetectMs,
  parseTimeScale,
} from './camera/fixtureQuery'
import type { FixtureCamera } from './camera/fixture'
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
  activityFromRoute,
  ensurePlayHash,
  initialRoute,
  listenHash,
  mountAppFrame,
  navigate,
  viewKindForRoute,
  type AppFrame,
} from './app/mountApp'
import { fillActivitySelect, loadCatalog } from './catalog/titles'
import { choiceFromPlayKey } from './home/playRoute'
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
import {
  createPlayer,
  ensureDefaultPlayers,
} from './api/playersClient'
import { audioBus } from './engine/audio'
import {
  createCountdown,
  idleCountdown,
  type CountdownState,
} from './engine/countdown'
import { createIdentityTracker } from './engine/identity'
import { PerfMonitor } from './engine/perf'
import type { CatalogApi } from './play/catalogSession'
import type { PartyController } from './play/bootParty'
/** Lazy Ready Check controller (loaded from onboarding/bootstrap). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type ReadySession = {
  getState: () => { baseline: { capturedAtMs: number } | null } | null
  onFrame: (input: any) => boolean
  handleKey: (key: string, code: string) => 'handled' | 'done' | 'ignore'
  destroy: () => void
}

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
let replayModal: { open(title: string, recording: SkeletonRecording | SlotRecording): void } | null = null
const recordingBuffer = new RecordingBuffer()

let cameraStatus: CameraStatus = 'idle'
let mediaStream: MediaStream | null = null
/** Stop callback for demo / phone / other non-getUserMedia sources. */
let stopDemo: (() => void) | null = null
/**
 * True only for canvas.captureStream demo/fixture cameras — not phone relay,
 * even though phone also passes a stop callback into bindStream.
 */
let syntheticStream = false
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
/** When true, round results are not persisted (Watch a demo / pointer play). */
let demoMode = false
let detectBusy = false
let lastSlottedPoses: Array<Array<{ x: number; y: number; visibility?: number }> | null> = []
let lastScreenPoses: Array<Array<{ x: number; y: number; visibility?: number }>> = []
let lastConnections: ReadonlyArray<{ start: number; end: number }> = []
let pointerTarget = { x: 0.5, y: 0.62 }
const slowDetectMs = parseSlowDetectMs(location.search)

let activityChoice: ActivityChoice = { id: 'squat' }
let activity: ActivityModule<unknown> = getActivity(activityChoice)
let activityState: unknown = activity.init(1, performance.now())
let sessionStartedAt: string | null = null
let activePlayerCount = 0
/** Max players observed during the current round (survives brief dropouts). */
let sessionPlayerCount = 1
let familyPlayers: Player[] = []
let activePlayerId: string | null = null
let guestPlayerIds = [asPlayerId('player-1'), asPlayerId('player-2')]
let countdown: CountdownState = idleCountdown()
let pendingStartAfterCountdown = false
let lastSpokenCue = ''
let bigScreen = false
let appRoot: HTMLElement | null = null
let appFrame: AppFrame | null = null
let playBooted = false
let homeMount: { destroy: () => void } | null = null
/** Bumps when leaving play / starting a new boot so stale async work stops. */
let playBootGen = 0
let selectingActivity = false
let refreshGen = 0
let refreshChain: Promise<void> = Promise.resolve()
let saveGen = 0
let saveChain: Promise<void> = Promise.resolve()
let shellActionsWired = false
let sessionBaseline: { capturedAtMs: number } | null = null
let readySession: ReadySession | null = null
/** True while the Ready Check chunk is loading / mounting (blocks countdown). */
let readyPending = false
/** Bumps to cancel stale Ready Check imports. */
let readyGen = 0
const identity = createIdentityTracker(MAX_PLAYERS)
const perf = new PerfMonitor()
let catalogHold = false
let catalogGen = 0
let catalogApi: CatalogApi | null = null
let partyCtrl: PartyController | null = null
let partyHold = false

function stopPlaySources(): void {
  stopLoop()
  readyGen += 1
  readyPending = false
  readySession?.destroy()
  readySession = null
  catalogApi?.abort()
  catalogApi = null
  catalogHold = false
  partyCtrl?.destroy()
  partyCtrl = null
  partyHold = false
  stopStream(mediaStream)
  mediaStream = null
  stopDemo?.()
  stopDemo = null
  syntheticStream = false
  fixtureCamera?.stop()
  fixtureCamera = null
  fixtureOriginMs = null
  fixtureRoundStartMs = null
  cameraStatus = 'idle'
  updateStatus('idle')
}

function wireShellActions(): void {
  if (shellActionsWired) return
  shellActionsWired = true
  window.addEventListener('movenest:shell-action', ((e: CustomEvent<string>) => {
    if (e.detail === 'mute') {
      audioBus.toggleMute()
      syncMuteButton()
    } else if (e.detail === 'fullscreen') {
      toggleFullscreen()
    }
  }) as EventListener)
}

function wireFamilyPlayerControls(): void {
  const select = document.getElementById('player-select')
  if (select && select.dataset.wired !== '1') {
    select.dataset.wired = '1'
    select.addEventListener('change', (e) => {
      activePlayerId = (e.target as HTMLSelectElement).value
    })
  }
  const form = document.getElementById('player-create-form')
  if (form && form.dataset.wired !== '1') {
    form.dataset.wired = '1'
    form.addEventListener('submit', (e) => {
      e.preventDefault()
      void (async () => {
        const name = (document.getElementById('player-name') as HTMLInputElement).value.trim()
        if (!name || !authSession) return
        try {
          const player = await createPlayer(config.apiBaseUrl, freshIdToken, name)
          familyPlayers = [...familyPlayers, player]
          activePlayerId = player.id
          const sel = document.getElementById('player-select') as HTMLSelectElement | null
          if (sel) renderPlayerSelect(sel, familyPlayers, activePlayerId)
          ;(document.getElementById('player-name') as HTMLInputElement).value = ''
          const st = document.getElementById('players-status')
          if (st) st.textContent = `Added ${player.name}`
        } catch (err) {
          const st = document.getElementById('players-status')
          if (st) {
            st.textContent = err instanceof Error ? err.message : 'Could not add player'
          }
        }
      })()
    })
  }
  void loadFamilyPlayers()
}

function startReadyCheckOrCountdown(): void {
  readySession?.destroy()
  readySession = null
  const q = new URLSearchParams(location.search)
  const force = q.get('ready') === '1'
  // Skip Ready Check for the active fixture/demo stream only — not merely because
  // the page was opened with ?camera=fixture:… (live camera / phone should gate).
  if (
    q.get('ready') === '0' ||
    q.get('skipReady') === '1' ||
    (!force && syntheticStream) ||
    !appRoot
  ) {
    readyPending = false
    beginCountdownThenActivity()
    return
  }
  const host = appRoot
  const gen = ++readyGen
  readyPending = true
  void import('./onboarding/bootstrap')
    .then(async (m) => {
      if (gen !== readyGen || !appRoot) return
      const r = await m.beginReadySession({
        host,
        choice: activityChoice,
        familyPlayers,
        activePlayerId,
        lastBaseline: sessionBaseline as import('./engine/types').Baseline | null,
        hasFixture: !!fixtureCamera,
        isDemo: syntheticStream && !fixtureCamera,
      })
      if (gen !== readyGen) {
        r.session?.destroy()
        return
      }
      readyPending = false
      if (r.skipped) {
        if (r.baseline) sessionBaseline = r.baseline
        beginCountdownThenActivity()
        return
      }
      readySession = r.session
    })
    .catch(() => {
      if (gen !== readyGen) return
      readyPending = false
      beginCountdownThenActivity()
    })
}

function $(id: string): HTMLElement {
  const el = document.getElementById(id)
  if (!el) throw new Error(`Missing #${id}`)
  return el
}

function $maybe(id: string): HTMLElement | null {
  return document.getElementById(id)
}

function setBusy(busy: boolean): void {
  const start = $maybe('btn-start') as HTMLButtonElement | null
  const demo = $maybe('btn-demo') as HTMLButtonElement | null
  if (start) start.disabled = busy
  if (demo) demo.disabled = busy
}

function modeLabel(): string {
  if (fixtureCamera) return `Fixture · ${fixtureCamera.name}${timeScale !== 1 ? ` · ×${timeScale}` : ''}`
  if (authSession) return `Signed in · ${authSession.email || 'family'}`
  if (isCloudConfigured(config)) return 'Cloud ready · guest until sign-in'
  return 'Guest · local only'
}

function syncMuteButton(): void {
  const btn = $maybe('btn-mute') as HTMLButtonElement | null
  if (!btn) return
  const muted = audioBus.isMuted()
  btn.textContent = muted ? 'Sound off' : 'Sound on'
  btn.setAttribute('aria-pressed', muted ? 'true' : 'false')
}

function syncHud(): void {
  const cards = $maybe('player-cards')
  if (cards) renderActivityHud(cards, activity.hud(activityState))
  const reset = $maybe('btn-reset') as HTMLButtonElement | null
  if (reset) reset.disabled = cameraStatus !== 'ready'
  const mode = $maybe('mode-badge')
  if (mode) mode.textContent = modeLabel()
  syncDownloadButton()
}

function syncDownloadButton(): void {
  const btn = $maybe('btn-download-landmarks') as HTMLButtonElement | null
  if (!btn) return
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
  const periodEl = $maybe('lb-period') as HTMLSelectElement | null
  const actEl = $maybe('lb-activity') as HTMLSelectElement | null
  const historyEl = $maybe('history')
  const leaderboardEl = $maybe('leaderboard')
  if (!periodEl || !actEl || !historyEl || !leaderboardEl) return
  const gen = ++refreshGen
  // Serialize refreshes and skip superseded gens so stale filters never win.
  const run = async () => {
    if (gen !== refreshGen) return
    try {
      await fillActivitySelect(actEl)
      if (gen !== refreshGen) return
      const period = periodEl.value as 'week' | 'all'
      const act = actEl.value as LeaderboardActivityValue
      await Promise.all([
        renderHistory(historyEl, store, {
          recordings,
          onReplay: (session) => {
            void (async () => {
              const recording = await recordings.get(session.id)
              if (!recording) return
              // Replay lives on the play root — show play so the modal is visible.
              if (appFrame) appFrame.setView('play')
              if (!replayModal && appFrame) {
                const { mountReplayModal } = await import('./ui/replay')
                replayModal = mountReplayModal(appFrame.playRoot)
              }
              const catalog = await loadCatalog()
              const key = activityKey(session.activity)
              const title =
                catalog[key]?.title ??
                (session.activity.kind === 'yoga' ? `Yoga ${session.activity.pose}` : session.activity.kind)
              replayModal?.open(`${title} · ${session.playerId}`, recording)
            })()
          },
        }),
        renderLeaderboard(leaderboardEl, store, period, act),
      ])
    } catch (err) {
      if (gen !== refreshGen) return
      const msg = err instanceof Error ? err.message : 'Could not load history'
      const paintErr = (host: HTMLElement) => {
        const p = document.createElement('p')
        p.className = 'panel-status'
        p.textContent = msg
        host.replaceChildren(p)
      }
      paintErr(historyEl)
      paintErr(leaderboardEl)
      console.warn('refreshLists failed', err)
    }
  }
  const p = refreshChain.then(run, run)
  refreshChain = p.catch(() => {})
  await p
}

function paintHint(choice: ActivityChoice): void {
  const el = $maybe('activity-hint')
  if (!el) return
  if (choice.id !== 'catalog') {
    el.textContent = activityHint(choice)
    return
  }
  const requested = choice.key
  el.textContent = requested
  void loadCatalog().then((catalog) => {
    if (activityChoice.id !== 'catalog' || activityChoice.key !== requested) return
    const entry = catalog[requested]
    const hint = $maybe('activity-hint')
    if (!entry || !hint) return
    hint.textContent = `${entry.title} · ${entry.description}`
  })
}

function updateStatus(status: CameraStatus, detail?: string): void {
  cameraStatus = status
  const statusEl = $maybe('status')
  if (statusEl) renderStatus(statusEl, status, detail)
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

function defaultRuntimeSlots() {
  const n = Math.max(1, Math.min(MAX_PLAYERS, identity.slotCount || activePlayerCount || 1))
  return Array.from({ length: n }, (_, index) => ({
    slot: (index === 0 ? 0 : 1) as 0 | 1,
    playerId: playerIdForIndex(index),
    name: index === 0 ? 'Kip' : 'Pia',
    color: index === 0 ? '#3dd6c6' : '#ff8c5a',
    kind: 'human' as const,
  }))
}

function launchCatalog(): void {
  if (activityChoice.id !== 'catalog') return
  const key = activityChoice.key
  catalogHold = true
  catalogApi?.abort()
  catalogApi = null
  const gen = ++catalogGen
  const slots = defaultRuntimeSlots()
  void import('./play/catalogSession').then(async (mod) => {
    if (gen !== catalogGen) return
    const blockMs = parseFixtureBlockMs()
    if (key === 'game:dumpling-catch') {
      const preview = await import('./play/dumplingPreview')
      await preview.ensureDumplingAudio()
    }
    const catchBot = fixtureCamera?.name === 'catch-bot' || fixtureName === 'catch-bot'
    catalogApi = await mod.attachCatalog({
      key,
      slots,
      skipIntro: timeScale >= 4 || catchBot || demoMode,
      practiceMs: catchBot || demoMode ? 0 : undefined,
      introMs: catchBot || demoMode ? 0 : undefined,
      ...(blockMs != null ? { blockMs } : {}),
      onEvent: (event) => {
        if (event.type === 'cue' && event.speak) audioBus.speak(event.cue)
        if (event.type === 'sfx') {
          audioBus.play(event.sound, { rate: event.rate })
        }
        if (event.type === 'fx' && event.kind === 'spawn' && key === 'game:dumpling-catch') {
          void import('./play/dumplingPreview').then((p) => audioBus.music(p.DUMPLING_MUSIC))
        }
      },
    })
    catalogHold = false
    sessionStartedAt = new Date().toISOString()
  })
}

async function finishCatalog(): Promise<void> {
  const outcome = catalogApi?.takeOutcome()
  if (!outcome || activityChoice.id !== 'catalog') return
  const startedAt = sessionStartedAt ?? new Date().toISOString()
  sessionStartedAt = null
  const endedAt = new Date().toISOString()
  const skipSave = demoMode
  if (!skipSave) {
    for (let i = 0; i < outcome.perSlot.length; i++) {
      const score = outcome.perSlot[i]?.score
      if (!score) continue
      const sequenceId = activityChoice.key.startsWith('workout:') ? activityChoice.key : undefined
      await store.save({
        id: asSessionId(ulid()),
        playerId: playerIdForIndex(i),
        activity: activityFromKey(activityChoice.key),
        score,
        startedAt,
        endedAt,
        v: 2,
        catalogVersion: activityChoice.key === 'game:dumpling-catch' ? 2 : 1,
        metrics: outcome.perSlot[i]?.metrics,
        context: sequenceId
          ? { mode: 'solo', sequenceId }
          : activityChoice.key === 'game:rooftop-rush'
            ? { mode: outcome.perSlot.filter((slot) => slot?.score).length > 1 ? 'versus' : 'vs-ai' }
            : undefined,
      })
      for (const block of outcome.perSlot[i]?.blocks ?? []) {
        await store.save({
          id: asSessionId(ulid()),
          playerId: playerIdForIndex(i),
          activity: activityFromKey(block.key),
          score: block.score,
          startedAt,
          endedAt,
          v: 2,
          catalogVersion: 1,
          metrics: block.metrics,
          context: { mode: 'solo', sequenceId: activityChoice.key },
        })
      }
    }
  }
  stopLoop()
  audioBus.stopMusic()
  if (appRoot) {
    showRoundSummary(
      appRoot,
      (catalogApi?.hud() ?? []).map((h) => ({
        label: h.label,
        primary: h.primary,
        detail: skipSave ? `${h.detail ?? ''} · practice (not saved)` : h.detail,
        color: h.color,
      })),
      skipSave ? 'Preview complete' : 'Round complete',
    )
  }
  audioBus.play('fanfare')
  if (!skipSave) await refreshLists()
}

function beginCountdownThenActivity(): void {
  if (partyHold) return
  if (activityChoice.id === 'catalog') {
    launchCatalog()
    return
  }
  const wall = performance.now()
  if (fixtureCamera && fixtureOriginMs == null) fixtureOriginMs = wall
  countdown = createCountdown(scaledNow(wall), 3)
  pendingStartAfterCountdown = true
  audioBus.play('countdown')
  audioBus.speak('Three')
}

async function startActivity(nowMs = performance.now()): Promise<void> {
  if (activityChoice.id === 'catalog' || partyHold) {
    paintHint(activityChoice)
    return
  }
  activity = await loadActivity(activityChoice)
  // Slots lock at round start (roadmap PR 2.1): never shrink mid-round on save.
  const slots = Math.max(1, Math.min(MAX_PLAYERS, identity.slotCount || activePlayerCount || 1))
  sessionPlayerCount = slots
  activityState = activity.init(slots, nowMs)
  sessionStartedAt = new Date().toISOString()
  recordingBuffer.reset()
  paintHint(activityChoice)
  lastSpokenCue = ''
  syncHud()
}

async function persistSessionSnapshot(opts?: { keepalive?: boolean }): Promise<void> {
  if (!sessionStartedAt || demoMode) return
  // Capture round data synchronously so an in-flight older save cannot drop this one.
  const gen = ++saveGen
  const startedAt = sessionStartedAt
  const endedAt = new Date().toISOString()
  const snapshot = recordingBuffer.isEmpty() ? null : recordingBuffer.snapshot()
  const n = Math.max(1, Math.min(MAX_PLAYERS, sessionPlayerCount || activePlayerCount || 1))
  const records: SessionResult[] = []
  for (let i = 0; i < n; i++) {
    const score = activity.result(activityState, i)
    if (!score) continue
    records.push({
      id: asSessionId(ulid()),
      playerId: playerIdForIndex(i),
      activity: activity.activityFor(activityState, i),
      score,
      startedAt,
      endedAt,
    })
  }

  const run = async () => {
    try {
      await Promise.all(
        records.map(async (record, i) => {
          await store.save(record, { keepalive: opts?.keepalive })
          const key = activityKey(record.activity)
          const gamesOptIn =
            typeof localStorage !== 'undefined' && localStorage.getItem('movenest.recordGames') === '1'
          if (snapshot && !opts?.keepalive && shouldUploadRecording(key, gamesOptIn)) {
            try {
              const slotRecording = perSlotRecordings(snapshot, key)[i]
              await recordings.save(record.id, slotRecording ?? snapshot)
            } catch (err) {
              console.warn('recording save failed', err)
            }
          }
        }),
      )
      // Only clear state if this save still owns the round (no newer save/start).
      if (gen === saveGen && sessionStartedAt === startedAt) {
        sessionStartedAt = null
        recordingBuffer.reset()
      }
      if (debugRecord && snapshot && !opts?.keepalive) {
        downloadRecordingSnapshot()
      }
      if (!opts?.keepalive) await refreshLists()
    } finally {
      syncDownloadButton()
    }
  }

  const p = saveChain.then(run, run)
  saveChain = p.catch(() => {})
  await p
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
  // Re-run Ready Check so activity-specific framing applies; fresh baselines skip.
  startReadyCheckOrCountdown()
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

let poseHandlers: {
  runDetect: (wallTs: number, video: HTMLVideoElement) => number
  onFrame: (now: number) => void
} | null = null

function poseHost() {
  return {
    get: () => ({
      fixtureCamera,
      fixtureOriginMs,
      fixtureRoundStartMs,
      tracker,
      identity,
      partyHold,
      partyCtrl,
      catalogHold,
      catalogApi,
      sessionPlayerCount,
      countdown,
      pendingStartAfterCountdown,
      readySession,
      readyPending,
      recordingBuffer,
      activity,
      activityState,
      demoMode,
      lastScreenPoses,
      lastConnections,
      lastSlottedPoses,
      stopDemo,
      syntheticStream,
      lastVideoTime,
      lastTs,
      detectBusy,
      fpsFrames,
      fpsWindowStart,
      fps,
      sessionBaseline,
      rafId,
    }),
    set: (patch: Record<string, unknown>) => {
      if ('fixtureOriginMs' in patch) fixtureOriginMs = patch.fixtureOriginMs as number | null
      if ('fixtureRoundStartMs' in patch) fixtureRoundStartMs = patch.fixtureRoundStartMs as number | null
      if ('activePlayerCount' in patch) activePlayerCount = patch.activePlayerCount as number
      if ('lastScreenPoses' in patch) lastScreenPoses = patch.lastScreenPoses as typeof lastScreenPoses
      if ('lastConnections' in patch) lastConnections = patch.lastConnections as typeof lastConnections
      if ('lastSlottedPoses' in patch) lastSlottedPoses = patch.lastSlottedPoses as typeof lastSlottedPoses
      if ('sessionPlayerCount' in patch) sessionPlayerCount = patch.sessionPlayerCount as number
      if ('countdown' in patch) countdown = patch.countdown as typeof countdown
      if ('pendingStartAfterCountdown' in patch)
        pendingStartAfterCountdown = patch.pendingStartAfterCountdown as boolean
      if ('activityState' in patch) activityState = patch.activityState
      if ('readySession' in patch) readySession = patch.readySession as typeof readySession
      if ('sessionBaseline' in patch) sessionBaseline = patch.sessionBaseline as typeof sessionBaseline
      if ('lastVideoTime' in patch) lastVideoTime = patch.lastVideoTime as number
      if ('lastTs' in patch) lastTs = patch.lastTs as number
      if ('detectBusy' in patch) detectBusy = patch.detectBusy as boolean
      if ('fpsFrames' in patch) fpsFrames = patch.fpsFrames as number
      if ('fpsWindowStart' in patch) fpsWindowStart = patch.fpsWindowStart as number
      if ('fps' in patch) fps = patch.fps as number
      if ('rafId' in patch) rafId = patch.rafId as number
    },
    $,
    scaledNow,
    speakCueFromHud,
    beginCountdownThenActivity,
    startActivity,
    persistSessionSnapshot,
    openRoundSummary,
    updateStatus,
    stopLoop,
    finishCatalog,
    syncHud,
    resizeOverlay,
    audioBus,
    perf,
    debugPerf,
    timeScale,
    slowDetectMs,
  }
}

async function ensurePoseHandlers(): Promise<NonNullable<typeof poseHandlers>> {
  if (poseHandlers) return poseHandlers
  const mod = await import('./play/poseHandlers')
  poseHandlers = mod.createPoseHandlers(poseHost())
  return poseHandlers
}

function onFrame(now: number): void {
  if (!poseHandlers) {
    rafId = requestAnimationFrame(onFrame)
    return
  }
  poseHandlers.onFrame(now)
}

async function bindStream(
  stream: MediaStream,
  stopSource: (() => void) | null = null,
  opts: { fixture?: FixtureCamera | null; synthetic?: boolean } = {},
): Promise<void> {
  stopLoop()
  stopStream(mediaStream)
  stopDemo?.()
  fixtureCamera?.stop()
  stopDemo = stopSource
  mediaStream = stream
  fixtureCamera = opts.fixture ?? null
  // Phone relay also passes stopSource — only canvas/fixture are synthetic.
  syntheticStream = !!(opts.fixture || opts.synthetic)
  fixtureOriginMs = null
  fixtureRoundStartMs = null

  const video = $('video') as HTMLVideoElement
  video.srcObject = stream
  await video.play()

  await ensureTracker()
  await ensurePoseHandlers()
  await audioBus.resume()
  lastVideoTime = -1
  lastTs = 0
  identity.reset()
  updateStatus('ready', fixtureCamera ? `Fixture camera: ${fixtureCamera.name}` : undefined)
  startReadyCheckOrCountdown()
  rafId = requestAnimationFrame(onFrame)
}

function stopLoop(): void {
  if (rafId) cancelAnimationFrame(rafId)
  rafId = 0
}

async function openPhoneSender(): Promise<void> {
  if (!appFrame) return
  if (playBooted) {
    playBootGen += 1
    void persistSessionSnapshot()
    stopPlaySources()
  }
  appFrame.setView('home')
  homeMount?.destroy()
  homeMount = null
  const { mountPhoneSender } = await import('./phone/mountPhone')
  const params = new URLSearchParams(location.search)
  const hashQuery = location.hash.includes('?')
    ? location.hash.slice(location.hash.indexOf('?') + 1)
    : ''
  const handle = mountPhoneSender(appFrame.homeRoot, {
    baseUrl: config.apiBaseUrl,
    initialCode: params.get('code') ?? new URLSearchParams(hashQuery).get('code') ?? '',
  })
  homeMount = handle
}

async function openPhoneReceiver(): Promise<void> {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const { mountPhoneReceiver } = await import('./phone/mountReceiver')
  let handle: { destroy: () => void } | null = null
  const close = () => {
    handle?.destroy()
    host.remove()
  }
  const fixtureQr = parseFixturePhoneQr(location.search)
  const receiverOpts = {
    baseUrl: config.apiBaseUrl,
    getToken: freshIdToken,
    onStream: (stream: MediaStream) => {
      void bindStream(stream, () => {
        for (const track of stream.getTracks()) track.stop()
      })
    },
    onClose: close,
    onLost: () => {
      close()
      void startCamera()
    },
  }
  if (fixtureQr) {
    const { memoryPairTransport } = await import('./phone/fixtureTransport')
    handle = mountPhoneReceiver(host, {
      ...receiverOpts,
      getToken: async () => 'fixture-token',
      transport: memoryPairTransport(),
    })
  } else {
    handle = mountPhoneReceiver(host, receiverOpts)
  }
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

function setDemoBanner(on: boolean, text?: string): void {
  const el = $maybe('demo-banner')
  if (!el) return
  el.hidden = !on
  if (text) el.textContent = text
}

function isDumplingRoute(): boolean {
  return activityChoice.id === 'catalog' && activityChoice.key === 'game:dumpling-catch'
}

async function startDemo(): Promise<void> {
  setBusy(true)
  if (isDumplingRoute()) {
    updateStatus('requesting', 'Loading demo…')
    demoMode = true
    setDemoBanner(true, 'Preview: Kip is playing. Press Start camera to play yourself.')
    try {
      const { createCatchBotFixture } = await import('./play/dumplingPreview')
      const fixture = await createCatchBotFixture(7)
      await bindStream(fixture.stream, fixture.stop, { fixture })
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Demo failed'
      updateStatus('error', message)
      demoMode = false
      setDemoBanner(false)
    } finally {
      setBusy(false)
    }
    return
  }
  updateStatus('requesting', 'Loading demo pose…')
  demoMode = false
  setDemoBanner(false)
  try {
    const demo = await createImageDemoStream(DEMO_IMAGE)
    await bindStream(demo.stream, demo.stop, { synthetic: true })
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Demo failed'
    updateStatus('error', message)
  } finally {
    setBusy(false)
  }
}

async function startPointerPlay(): Promise<void> {
  if (!isDumplingRoute()) return
  setBusy(true)
  demoMode = true
  setDemoBanner(true, 'Practice: move with mouse or arrow keys. Scores are not saved.')
  updateStatus('requesting', 'Starting pointer play…')
  try {
    const { createPointerFixture } = await import('./play/dumplingPreview')
    const onKey = (e: KeyboardEvent) => {
      const step = 0.02
      if (e.key === 'ArrowLeft') pointerTarget.x = Math.max(0.15, pointerTarget.x - step)
      if (e.key === 'ArrowRight') pointerTarget.x = Math.min(0.85, pointerTarget.x + step)
      if (e.key === 'ArrowUp') pointerTarget.y = Math.max(0.35, pointerTarget.y - step)
      if (e.key === 'ArrowDown') pointerTarget.y = Math.min(0.85, pointerTarget.y + step)
    }
    window.addEventListener('keydown', onKey)
    const stage = $('stage')
    const onMove = (e: PointerEvent) => {
      const r = stage.getBoundingClientRect()
      pointerTarget.x = Math.min(0.9, Math.max(0.1, (e.clientX - r.left) / r.width))
      pointerTarget.y = Math.min(0.9, Math.max(0.35, (e.clientY - r.top) / r.height))
    }
    stage.addEventListener('pointermove', onMove)
    const fixture = await createPointerFixture(() => pointerTarget)
    const prevStop = fixture.stop
    fixture.stop = () => {
      window.removeEventListener('keydown', onKey)
      stage.removeEventListener('pointermove', onMove)
      prevStop()
    }
    await bindStream(fixture.stream, fixture.stop, { fixture })
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Pointer play failed'
    updateStatus('error', message)
    demoMode = false
    setDemoBanner(false)
  } finally {
    setBusy(false)
  }
}

async function startFixture(name: string): Promise<void> {
  setBusy(true)
  updateStatus('requesting', `Loading fixture “${name}”…`)
  try {
    if (name === 'catch-bot') {
      demoMode = true
      setDemoBanner(true, 'Preview: Kip is playing. Press Start camera to play yourself.')
      const { createCatchBotFixture } = await import('./play/dumplingPreview')
      const fixture = await createCatchBotFixture(7)
      await bindStream(fixture.stream, fixture.stop, { fixture })
      return
    }
    const { createFixtureCamera } = await import('./camera/fixture')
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
  const signOutBtn = $maybe('btn-signout') as HTMLButtonElement | null
  const signInBtn = $maybe('btn-signin') as HTMLButtonElement | null
  const signUpBtn = $maybe('btn-signup') as HTMLButtonElement | null
  const demoBtn = $maybe('btn-demo-login') as HTMLButtonElement | null
  const playersPanel = $maybe('players-panel')
  if (session && isCloudConfigured(config)) {
    store = new ApiSessionStore(config.apiBaseUrl, freshIdToken)
    recordings = new ApiRecordingStore(config.apiBaseUrl, freshIdToken)
    if (signOutBtn) signOutBtn.hidden = false
    if (signInBtn) signInBtn.hidden = true
    if (signUpBtn) signUpBtn.hidden = true
    if (demoBtn) demoBtn.hidden = true
    if (playersPanel) playersPanel.hidden = false
    void loadFamilyPlayers()
  } else {
    store = new LocalSessionStore()
    recordings = new LocalRecordingStore()
    if (signOutBtn) signOutBtn.hidden = true
    if (signInBtn) signInBtn.hidden = false
    if (signUpBtn) signUpBtn.hidden = false
    if (demoBtn) demoBtn.hidden = false
    if (playersPanel) playersPanel.hidden = true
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
    const select = $maybe('player-select') as HTMLSelectElement | null
    if (select) renderPlayerSelect(select, familyPlayers, activePlayerId)
    const st = $maybe('players-status')
    if (st) st.textContent = `${familyPlayers.length} players ready`
  } catch (err) {
    const st = $maybe('players-status')
    if (st) {
      st.textContent = err instanceof Error ? err.message : 'Could not load players'
    }
  }
}

function setAuthStatus(msg: string): void {
  const el = $maybe('auth-status')
  if (el) el.textContent = msg
}

function setCoachStatus(msg: string): void {
  $('coach-status').textContent = msg
}

function coachPlayerId(): string {
  return asPlayerId(activePlayerId ?? familyPlayers[0]?.id ?? 'player-1')
}

async function runCoach(): Promise<void> {
  const [{ renderCoachError, renderCoachReport }, coachApi] = await Promise.all([
    import('./ui/coach'),
    import('./api/coachClient'),
  ])
  const { CoachApiError, requestCoachReport, waitForCoachReport } = coachApi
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
  const [{ renderCoachError, renderPlanLab }, coachApi] = await Promise.all([
    import('./ui/coach'),
    import('./api/coachClient'),
  ])
  const { CoachApiError, requestPlanLab, waitForPlanLab } = coachApi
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
  const label = $maybe('confirm-code-label')
  const btn = $maybe('btn-confirm') as HTMLButtonElement | null
  if (label) label.hidden = !visible
  if (btn) btn.hidden = !visible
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

function sameChoice(a: ActivityChoice, b: ActivityChoice): boolean {
  if (a.id !== b.id) return false
  if (a.id === 'yoga' && b.id === 'yoga') return a.pose === b.pose
  if (a.id === 'catalog' && b.id === 'catalog') return a.key === b.key
  return true
}

function selectActivity(choice: ActivityChoice, opts: { fromRoute?: boolean } = {}): void {
  if (selectingActivity && sameChoice(activityChoice, choice)) return
  activityChoice = choice
  if (!opts.fromRoute) ensurePlayHash(choice)
  if (choice.id === 'catalog') {
    partyHold = false
    paintHint(choice)
    if (playBooted && cameraStatus === 'ready') launchCatalog()
    return
  }
  catalogApi?.abort()
  catalogApi = null
  catalogHold = false
  const select = document.getElementById('activity-select') as HTMLSelectElement | null
  if (select) {
    const value =
      choice.id === 'yoga' ? `yoga:${choice.pose}` : choice.id
    if (select.value !== value) select.value = value
  }
  selectingActivity = true
  void (async () => {
    try {
      activity = await loadActivity(choice)
      activityState = activity.init(
        Math.max(1, sessionPlayerCount || activePlayerCount || 1),
        performance.now(),
      )
      if (playBooted) await resetActivity(cameraStatus === 'ready')
    } finally {
      selectingActivity = false
    }
  })()
}

async function showHomeView(kind: 'home' | 'family' | 'coach'): Promise<void> {
  if (!appFrame) return
  appFrame.setView(kind)
  homeMount?.destroy()
  homeMount = null
  // Restore Cognito session before Family/Coach so lists hit the API store.
  if (!authSession) {
    try {
      applyAuthSession(await auth.currentSession())
    } catch {
      /* guest */
    }
  }
  let mod: typeof import('./home/mountHome')
  try {
    mod = await import('./home/mountHome')
  } catch (err) {
    appFrame.homeRoot.innerHTML = `
      <div class="home-shell">
        <p class="brand">MoveNest</p>
        <p class="home-hint" role="alert">Could not load this screen. Check your connection and retry.</p>
        <button type="button" class="btn primary" id="home-retry">Retry</button>
      </div>`
    appFrame.homeRoot.querySelector('#home-retry')?.addEventListener('click', () => {
      void showHomeView(kind)
    })
    console.warn('home chunk failed', err)
    return
  }
  if (kind === 'home') {
    homeMount = mod.mountHome(appFrame.homeRoot, {
      onPlay: (key) => {
        const choice = choiceFromPlayKey(key)
        if (choice) selectActivity(choice)
      },
    })
    return
  }
  if (kind === 'family') {
    homeMount = mod.mountFamily(appFrame.homeRoot)
    const lb = appFrame.homeRoot.querySelector<HTMLSelectElement>('#lb-activity')
    if (lb) await fillActivitySelect(lb)
    document.getElementById('lb-period')?.addEventListener('change', () => void refreshLists())
    document.getElementById('lb-activity')?.addEventListener('change', () => void refreshLists())
    document.getElementById('btn-refresh-history')?.addEventListener('click', () => void refreshLists())
    wireFamilyPlayerControls()
    void refreshLists()
    return
  }
  homeMount = mod.mountCoachScreen(appFrame.homeRoot)
  document.getElementById('btn-coach')?.addEventListener('click', () => void runCoach())
  document.getElementById('btn-plan-lab')?.addEventListener('click', () => void runPlanLab())
  wireAuthPanel()
}

function wireAuthPanel(): void {
  const form = document.getElementById('auth-form')
  if (!form || form.dataset.wired === '1') return
  form.dataset.wired = '1'
  const authHint = document.getElementById('auth-hint')
  if (authHint) {
    authHint.textContent = isCloudConfigured(config)
      ? (config.demoFamilyHint ??
        'Sign in to sync sessions and unlock the AI coach.')
      : 'Local guest mode. After AWS deploy, /config.json enables Cognito sign-in (docs/SETUP-AWS.md).'
  }
  form.addEventListener('submit', (e) => {
    e.preventDefault()
    void (async () => {
      const email = (document.getElementById('auth-email') as HTMLInputElement).value.trim()
      const password = (document.getElementById('auth-password') as HTMLInputElement).value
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
  document.getElementById('btn-signup')?.addEventListener('click', () => {
    void (async () => {
      const email = (document.getElementById('auth-email') as HTMLInputElement).value.trim()
      const password = (document.getElementById('auth-password') as HTMLInputElement).value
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
  document.getElementById('btn-confirm')?.addEventListener('click', () => {
    void (async () => {
      const email = (document.getElementById('auth-email') as HTMLInputElement).value.trim()
      const code = (document.getElementById('auth-confirm-code') as HTMLInputElement).value.trim()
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
  document.getElementById('btn-demo-login')?.addEventListener('click', () => {
    void (async () => {
      const email = (document.getElementById('auth-email') as HTMLInputElement).value.trim()
      const password = (document.getElementById('auth-password') as HTMLInputElement).value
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
  document.getElementById('btn-signout')?.addEventListener('click', () => {
    void (async () => {
      await auth.signOut()
      applyAuthSession(null)
      setAuthStatus('Signed out — back to guest mode.')
    })()
  })
}

async function ensurePlayBooted(choice: ActivityChoice): Promise<void> {
  if (!appFrame) return
  appFrame.setView('play')
  activityChoice = choice
  if (playBooted) {
    selectActivity(choice, { fromRoute: true })
    return
  }
  const bootId = ++playBootGen
  playBooted = true
  const root = appFrame.playRoot
  appRoot = root
  mountShell(root)
  const { mountReplayModal } = await import('./ui/replay')
  replayModal = mountReplayModal(root)

  wireAuthPanel()
  wireShellActions()
  syncMuteButton()
  applyAuthSession(await auth.currentSession())
  if (bootId !== playBootGen) return

  wireFamilyPlayerControls()

  const activitySelect = $('activity-select') as HTMLSelectElement
  activitySelect.addEventListener('change', (e) => {
    const value = (e.target as HTMLSelectElement).value
    selectActivity(parseActivityChoice(value))
  })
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
        startReadyCheckOrCountdown()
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
    if (viewKindForRoute(initialRoute()) !== 'play' && !playBooted) return
    if (appFrame && appFrame.playRoot.hidden) return
    const tag = (e.target as HTMLElement | null)?.tagName
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return
    if (readySession && e.key !== 'Escape') {
      if (e.key === 'Enter' || e.code === 'Space') {
        e.preventDefault()
        const result = readySession.handleKey(e.key, e.code)
        if (result === 'done') {
          sessionBaseline = readySession.getState()?.baseline ?? sessionBaseline
          readySession.destroy()
          readySession = null
          beginCountdownThenActivity()
        }
      }
      return
    }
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
      if (readySession) {
        readyGen += 1
        readyPending = false
        readySession.destroy()
        readySession = null
      }
      if (bigScreen) toggleFullscreen()
      hideRoundSummary(root)
      navigate({ name: 'home' })
    } else if (/^[1-6]$/.test(e.key)) {
      const hot = ACTIVITY_HOTKEYS[Number(e.key) - 1]
      if (hot) selectActivity(hot)
    }
  })

  document.addEventListener('fullscreenchange', () => {
    if (!document.fullscreenElement && bigScreen) {
      bigScreen = false
      setBigScreenMode(false)
    }
  })

  updateStatus('idle')
  if (bootId !== playBootGen) return
  if (choice.id !== 'catalog') await startActivity()
  if (bootId !== playBootGen) return
  await refreshLists()
  syncDownloadButton()

  window.setTimeout(() => {
    prefetchAllActivities()
    if (!fixtureName) void import('./pose/landmarker')
  }, 1500)

  $('btn-start').addEventListener('click', () => {
    demoMode = false
    setDemoBanner(false)
    void startCamera()
  })
  $('btn-phone').addEventListener('click', () => void openPhoneReceiver())
  $('btn-demo').addEventListener('click', () => void startDemo())
  $maybe('btn-pointer')?.addEventListener('click', () => void startPointerPlay())
  $('btn-reset').addEventListener('click', () => void resetActivity(true))

  const syncDemoButtons = () => {
    const demoBtn = $('btn-demo') as HTMLButtonElement
    const pointerBtn = $maybe('btn-pointer') as HTMLButtonElement | null
    if (isDumplingRoute()) {
      demoBtn.textContent = 'Watch a demo'
      demoBtn.classList.add('compact')
      if (pointerBtn) pointerBtn.hidden = false
    } else {
      demoBtn.textContent = 'Try demo pose'
      if (pointerBtn) pointerBtn.hidden = true
    }
  }
  syncDemoButtons()

  if (choice.id === 'catalog') {
    const opt = document.createElement('option')
    opt.value = choice.key
    opt.textContent = choice.key.replace(/^game:/, '').replace(/-/g, ' ')
    activitySelect.append(opt)
    activitySelect.value = choice.key
    void loadCatalog().then((map) => {
      const title = map[choice.key]?.title
      if (title) opt.textContent = title
    })
    paintHint(choice)
  } else {
    const value = choice.id === 'yoga' ? `yoga:${choice.pose}` : choice.id
    activitySelect.value = value
    activity = await loadActivity(choice)
    if (bootId !== playBootGen) return
    activityState = activity.init(1, performance.now())
    paintHint(choice)
  }

  if (fixtureName && !partyHold) {
    if (bootId !== playBootGen) return
    await startFixture(fixtureName)
  }
}

async function boot(): Promise<void> {
  const host = document.querySelector<HTMLElement>('#app')
  if (!host) throw new Error('#app missing')
  appFrame = mountAppFrame(host)
  appRoot = appFrame.root

  config = await loadRuntimeConfig()
  auth = createAuthClient(config)
  store = new LocalSessionStore()
  recordings = new LocalRecordingStore()
  wireShellActions()

  const route0 = initialRoute()
  if (route0.name === 'home' && !location.hash) {
    navigate({ name: 'home' })
  } else if (route0.name === 'play' && parseFixtureCameraParam(location.search)) {
    const choice0 = activityFromRoute(route0) ?? { id: 'squat' as const }
    ensurePlayHash(choice0)
  }

  const openParty = async () => {
    partyHold = true
    const mod = await import('./play/bootParty')
    if (!playBooted) {
      await ensurePlayBooted({ id: 'squat' })
    }
    if (!appFrame) return
    appFrame.setView('play')
    partyCtrl?.destroy()
    const skipIntro = timeScale >= 4
    partyCtrl = await mod.mountParty({
      root: appFrame.playRoot,
      slots: [
        { slot: 0, playerId: playerIdForIndex(0), name: 'Kip', color: '#3dd6c6', kind: 'human' },
        { slot: 1, playerId: playerIdForIndex(1), name: 'Pia', color: '#ff8c5a', kind: 'human' },
      ],
      rounds: mod.partyRoundCountFromSearch(),
      seed: mod.partySeedFromSearch(),
      autoStart: !!fixtureName,
      skipIntro,
      onEvent: (event) => {
        if (event.type === 'cue' && event.speak) audioBus.speak(event.cue)
        if (event.type === 'sfx' && event.sound === 'pop') audioBus.play('pop')
        if (event.type === 'sfx' && event.sound === 'hit') audioBus.play('hit')
      },
      onSessions: async (sessions) => {
        for (const session of sessions) await store.save(session)
        await refreshLists()
      },
      onMatch: async (match) => {
        if (!authSession || !isCloudConfigured(config)) return
        const token = await freshIdToken()
        if (!token) return
        const { postMatch } = await import('./api/matchesClient')
        await postMatch(config.apiBaseUrl, token, match)
      },
    })
    const hint = $maybe('activity-hint')
    if (hint) hint.textContent = 'Nest Party · stars each round, podium at the end.'
    if (fixtureName && cameraStatus !== 'ready') await startFixture(fixtureName)
    else if (cameraStatus === 'ready' && !rafId) rafId = requestAnimationFrame(onFrame)
  }

  const applyRoute = async () => {
    const route = initialRoute()
    const kind = viewKindForRoute(route)
    if (route.name === 'party') {
      await openParty()
      return
    }
    if (route.name === 'phone') {
      await openPhoneSender()
      return
    }
    if (kind === 'play') {
      const choice = activityFromRoute(route)
      if (!choice) {
        // Unknown play key (Nest Party / Nest Gym / typo) — stay on home.
        navigate({ name: 'home' })
        await showHomeView('home')
        return
      }
      homeMount?.destroy()
      homeMount = null
      await ensurePlayBooted(choice)
      return
    }
    // Leaving play: stop camera/demo/fixture and save with recordings (not keepalive).
    if (playBooted) {
      playBootGen += 1
      void persistSessionSnapshot()
      stopPlaySources()
    }
    await showHomeView(kind)
  }

  listenHash(() => {
    void applyRoute()
  })

  window.addEventListener('beforeunload', () => {
    void persistSessionSnapshot({ keepalive: true })
    stopLoop()
    tracker?.close()
    stopStream(mediaStream)
    stopDemo?.()
    fixtureCamera?.stop()
  })
}

void boot()
