import type { ActivityKey, Difficulty } from '@movenest/shared'
import type { ActivityDefinition, ActivityEvent, RoundOutcome, SlotHud, SlotResult } from './activity'
import { createRenderer } from '../render/renderer'
import { buildBodyFrame, toJoints } from './body'
import { DEFAULT_ONE_EURO, LandmarkSmoother, defaultJointParams } from './filters'
import { mulberry32, randomSeed } from './rng'
import type { Baseline, FrameInput, Joint, RuntimePhase, Slot, SlotInfo, Vec2 } from './types'

const DEFAULT_INTRO_MS = 1000
const COUNTDOWN_MS = 3000
/** Cap extrapolation at one pose frame / 50 ms. */
const MAX_EXTRAP_MS = 50

export interface RunOptions<Cfg> {
  seed?: number
  slots: readonly SlotInfo[]
  difficulty: Difficulty
  config?: Cfg
  /** Multiplies timestamps relative to the first onPoses call. */
  timeScale?: number
  skipIntro?: boolean
  /** Overrides the activity duration (party rounds are 30s). */
  durationMs?: number
  /** Override intro length (party shortens). */
  introMs?: number
  /** Override practice timeout (party shortens). 0 skips practice. */
  practiceMs?: number
  baseline?: Baseline | null
  onEvent?: (event: ActivityEvent) => void
}

export interface PoseLike {
  x: number
  y: number
  visibility?: number
}

export interface RunView {
  ctx: CanvasRenderingContext2D
  w: number
  h: number
}

export interface RunHandle {
  readonly phase: RuntimePhase
  readonly seed: number
  onPoses(
    poses: readonly (readonly PoseLike[] | null)[],
    tMs: number,
    view?: RunView,
  ): void
  /** Draw at display rate using landmark interpolation. */
  draw(view: RunView, nowMs: number): void
  abort(): void
  outcome: Promise<RoundOutcome>
  hud(): readonly SlotHud[]
  /** Interpolated joints between the last two pose frames (60fps attach). */
  bodiesAt(alpha: number): Array<Joint[] | null>
  takeOutcome(): RoundOutcome | null
}

export function lerpJoints(a: readonly Joint[], b: readonly Joint[], t: number): Joint[] {
  const n = Math.max(a.length, b.length)
  const out: Joint[] = []
  const u = t < 0 ? 0 : t > 1 ? 1 : t
  for (let i = 0; i < n; i++) {
    const p = a[i]
    const q = b[i]
    if (!p && !q) continue
    const from = p ?? q!
    const to = q ?? p!
    out.push({
      x: from.x + (to.x - from.x) * u,
      y: from.y + (to.y - from.y) * u,
      v: to.v,
    })
  }
  return out
}

export function startRun<S, Cfg>(
  def: ActivityDefinition<S, Cfg>,
  opts: RunOptions<Cfg>,
): RunHandle {
  const seed = opts.seed ?? randomSeed()
  const rng = mulberry32(seed)
  const hasPractice = !!def.practice && (opts.practiceMs === undefined || opts.practiceMs > 0)
  const introMs = opts.skipIntro
    ? 0
    : (opts.introMs ?? def.intro?.durationMs ?? DEFAULT_INTRO_MS)
  const practiceMs = hasPractice
    ? (opts.practiceMs ?? def.practice!.timeoutMs)
    : 0
  const durationMs = opts.durationMs ?? def.durationMs ?? 30_000
  const scale = opts.timeScale && opts.timeScale > 0 ? opts.timeScale : 1
  const jointParams = defaultJointParams()
  const smoothers = [
    new LandmarkSmoother(DEFAULT_ONE_EURO, jointParams),
    new LandmarkSmoother(DEFAULT_ONE_EURO, jointParams),
  ]
  let phase: RuntimePhase = introMs > 0 ? 'intro' : practiceMs > 0 ? 'practice' : 'countdown'
  let origin: number | null = null
  let state = def.init({
    seed,
    slots: opts.slots,
    difficulty: opts.difficulty,
    config: (opts.config ?? undefined) as Cfg,
    nowMs: 0,
  })
  let logical = 0
  let settled = false
  let outcomeValue: RoundOutcome | null = null
  let prevJoints: Array<Joint[] | null> = []
  let currJoints: Array<Joint[] | null> = []
  let lastPoseLogical = 0
  let prevPoseLogical = 0
  let poseInterval = 33
  let lastAspect = 16 / 9
  let lastFrame: FrameInput | null = null
  let practiceDone = false
  let resolveOutcome: (o: RoundOutcome) => void = () => {}
  const outcome = new Promise<RoundOutcome>((resolve) => {
    resolveOutcome = resolve
  })

  const emit = (event: ActivityEvent) => {
    if (event.type === 'practice-done') practiceDone = true
    opts.onEvent?.(event)
  }

  const phaseBounds = () => {
    const practiceStart = introMs
    const countdownStart = practiceStart + practiceMs
    const playStart = countdownStart + COUNTDOWN_MS
    const summaryStart = playStart + durationMs
    return { practiceStart, countdownStart, playStart, summaryStart }
  }

  const updatePhase = () => {
    const { practiceStart, countdownStart, playStart, summaryStart } = phaseBounds()
    if (logical < practiceStart) phase = 'intro'
    else if (practiceMs > 0 && logical < countdownStart && !practiceDone) phase = 'practice'
    else if (logical < playStart) {
      // Practice ended early → jump logical offset so countdown starts now.
      if (practiceMs > 0 && practiceDone && logical < countdownStart) {
        // Keep phase as countdown once practiceDone; clamp into countdown window.
        phase = 'countdown'
      } else if (logical < countdownStart) {
        phase = practiceMs > 0 ? 'practice' : 'countdown'
      } else {
        phase = 'countdown'
      }
    } else if (logical < summaryStart) phase = 'playing'
    else phase = 'summary'

    // After practice-done, treat remaining practice window as countdown.
    if (practiceDone && phase === 'practice') phase = 'countdown'
  }

  const finish = (endedLogical: number) => {
    if (settled) return
    settled = true
    phase = 'summary'
    const perSlot = opts.slots.map((slot) => def.result(state, slot.slot))
    outcomeValue = {
      key: def.key,
      seed,
      startedAt: new Date(0).toISOString(),
      endedAt: new Date(endedLogical).toISOString(),
      perSlot,
      winner: winnerOf(perSlot),
    }
    resolveOutcome(outcomeValue)
  }

  const buildFrame = (
    jointsList: Array<Joint[] | null>,
    poses: readonly (readonly PoseLike[] | null)[],
    tPlay: number,
    aspect: number,
    dtMs: number,
  ): FrameInput => {
    const bodies = jointsList.map((joints, i) => {
      if (!joints) return null
      const raw = toJoints(poses[i] ?? [])
      return buildBodyFrame((i === 0 ? 0 : 1) as Slot, joints, raw, opts.baseline ?? null, aspect)
    })
    return { tMs: Math.max(0, tPlay), dtMs, aspect, bodies, runtimePhase: phase }
  }

  const renderPhase = (view: RunView, frame: FrameInput, drawLogical: number) => {
    const r = createRenderer(view.ctx, view.w, view.h)
    const aspect = frame.aspect
    const { practiceStart, countdownStart, playStart } = phaseBounds()
    if (phase === 'intro') {
      if (def.drawIntro) {
        def.drawIntro(r, Math.max(0, drawLogical), aspect)
      } else {
        r.text(def.rules.title, iso(0.5, 0.4, aspect), { size: 42 })
        r.text(def.rules.rule, iso(0.5, 0.52, aspect), { size: 22, color: '#d5dcf2' })
      }
      return
    }
    if (phase === 'countdown') {
      const left = playStart - drawLogical
      const n = Math.ceil(left / 1000)
      r.text(String(Math.max(1, n)), iso(0.5, 0.45, aspect), { size: 96 })
      if (def.drawOverlay) def.drawOverlay(state, frame, r)
      return
    }
    if (phase === 'practice' || phase === 'playing' || phase === 'summary') {
      def.draw(state, frame, r)
      def.drawOverlay?.(state, frame, r)
      return
    }
    void practiceStart
    void countdownStart
  }

  const handle: RunHandle = {
    get phase() {
      return phase
    },
    seed,
    outcome,
    hud: () => def.hud(state),
    bodiesAt(alpha: number) {
      return currJoints.map((curr, i) => {
        const prev = prevJoints[i]
        if (!curr) return null
        if (!prev) return curr
        return lerpJoints(prev, curr, alpha)
      })
    },
    abort() {
      if (settled) return
      phase = 'done'
      settled = true
      outcomeValue = {
        key: def.key,
        seed,
        startedAt: new Date(0).toISOString(),
        endedAt: new Date(logical).toISOString(),
        perSlot: opts.slots.map(() => null),
        winner: null,
      }
      resolveOutcome(outcomeValue)
    },
    takeOutcome: () => outcomeValue,
    onPoses(poses, tMs, view) {
      if (settled && phase !== 'summary') return
      if (origin === null) origin = tMs
      logical = (tMs - origin) * scale
      updatePhase()

      const aspect = view && view.h > 0 ? view.w / view.h : lastAspect
      lastAspect = aspect
      const dtMs = lastPoseLogical > 0 ? Math.max(1, logical - lastPoseLogical) : 16
      prevPoseLogical = lastPoseLogical
      if (lastPoseLogical > 0) {
        poseInterval = Math.max(8, Math.min(200, logical - lastPoseLogical))
      }
      lastPoseLogical = logical
      prevJoints = currJoints
      currJoints = poses.map((pose, i) => {
        if (!pose || pose.length === 0) return null
        const raw = toJoints(pose)
        const smoother = smoothers[i] ?? smoothers[0]!
        return smoother.smooth(logical, raw)
      })

      const { playStart, countdownStart } = phaseBounds()
      // Practice uses its own clock from intro end; playing from playStart.
      let tPlay = 0
      if (phase === 'practice') {
        tPlay = Math.max(0, logical - introMs)
      } else if (phase === 'playing') {
        tPlay = Math.max(0, logical - playStart)
      }

      const frame = buildFrame(currJoints, poses, tPlay, aspect, dtMs)
      lastFrame = frame

      if (phase === 'practice' || phase === 'playing') {
        state = def.step(state, frame, { rng, emit })
        if (phase === 'playing' && def.phase(state) === 'complete') phase = 'summary'
        // Early practice end → advance origin so countdown begins immediately.
        if (phase === 'practice' && practiceDone) {
          // Shift origin so logical maps to countdownStart.
          const target = countdownStart
          origin = tMs - target / scale
          logical = target
          updatePhase()
        }
      }

      // Backward-compat: callers that still pass view get an immediate draw.
      if (view) handle.draw(view, tMs)
      if (phase === 'summary') finish(logical)
    },
    draw(view, nowMs) {
      if (settled && phase === 'done') return
      const aspect = view.h > 0 ? view.w / view.h : lastAspect
      let alpha = 1
      if (poseInterval > 0 && lastPoseLogical > 0 && origin !== null) {
        const drawLogical = (nowMs - origin) * scale
        const age = drawLogical - lastPoseLogical
        alpha = age / poseInterval
        // Cap extrapolation: [0, 1.5] and ≤ 50 ms ahead.
        const maxAlpha = 1 + Math.min(0.5, MAX_EXTRAP_MS / poseInterval)
        if (alpha < 0) alpha = 0
        if (alpha > maxAlpha) alpha = maxAlpha
      }
      const joints = handle.bodiesAt(alpha)
      const { playStart } = phaseBounds()
      let tPlay = 0
      const drawLogical =
        origin !== null ? (nowMs - origin) * scale : logical
      if (phase === 'practice') tPlay = Math.max(0, drawLogical - introMs)
      else if (phase === 'playing' || phase === 'summary') {
        tPlay = Math.max(0, drawLogical - playStart)
      }
      const emptyPoses = joints.map(() => null)
      const frame =
        lastFrame ??
        buildFrame(joints, emptyPoses, tPlay, aspect, 16)
      // Rebuild bodies from interpolated joints for smooth art.
      const bodies = joints.map((j, i) => {
        if (!j) return null
        return buildBodyFrame(
          (i === 0 ? 0 : 1) as Slot,
          j,
          lastFrame?.bodies[i]?.raw ?? j,
          opts.baseline ?? null,
          aspect,
        )
      })
      const drawFrame: FrameInput = {
        tMs: tPlay,
        dtMs: frame.dtMs,
        aspect,
        bodies,
      }
      renderPhase(view, drawFrame, drawLogical)
      void prevPoseLogical
    },
  }
  return handle
}

function iso(x: number, y: number, aspect: number): Vec2 {
  return { x: x * aspect, y }
}

function scoreNum(result: SlotResult | null): number | null {
  if (!result) return null
  const s = result.score
  switch (s.kind) {
    case 'points':
      return s.points
    case 'reps':
      return s.reps
    case 'hold':
      return s.bestHoldMs
    case 'time':
      return s.finished ? -s.ms : null
    case 'match':
      return s.stars
    case 'workout':
      return s.formScore
    case 'flow':
      return s.avgMatch
  }
}

function winnerOf(perSlot: readonly (SlotResult | null)[]): Slot | 'tie' | null {
  if (perSlot.length < 2) return null
  const a = scoreNum(perSlot[0] ?? null)
  const b = scoreNum(perSlot[1] ?? null)
  if (a === null || b === null) return null
  if (a === b) return 'tie'
  return a > b ? 0 : 1
}

export async function loadDefinition(
  key: ActivityKey,
): Promise<ActivityDefinition<unknown, unknown>> {
  const { loadDefinitionByKey } = await import('../activities/catalogManifest')
  return loadDefinitionByKey(key)
}

export interface ActivityRuntime {
  load(key: ActivityKey): Promise<ActivityDefinition<unknown, unknown>>
  start<S, Cfg>(def: ActivityDefinition<S, Cfg>, opts: RunOptions<Cfg>): RunHandle
}

export function createActivityRuntime(): ActivityRuntime {
  const cache = new Map<ActivityKey, Promise<ActivityDefinition<unknown, unknown>>>()
  return {
    async load(key) {
      let pending = cache.get(key)
      if (!pending) {
        pending = loadDefinition(key)
        cache.set(key, pending)
      }
      return pending
    },
    start(def, opts) {
      return startRun(def, opts)
    },
  }
}
