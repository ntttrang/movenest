import type { ActivityKey, Difficulty } from '@movenest/shared'
import type { ActivityDefinition, ActivityEvent, RoundOutcome, SlotHud, SlotResult } from './activity'
import { createRenderer } from '../render/renderer'
import { buildBodyFrame, toJoints } from './body'
import { LandmarkSmoother } from './filters'
import { mulberry32, randomSeed } from './rng'
import type { Baseline, FrameInput, Joint, RuntimePhase, Slot, SlotInfo, Vec2 } from './types'

const INTRO_MS = 1000
const COUNTDOWN_MS = 3000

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
  const introMs = opts.skipIntro ? 0 : INTRO_MS
  const durationMs = opts.durationMs ?? def.durationMs ?? 30_000
  const scale = opts.timeScale && opts.timeScale > 0 ? opts.timeScale : 1
  const smoothers = [new LandmarkSmoother(), new LandmarkSmoother()]
  let phase: RuntimePhase = introMs > 0 ? 'intro' : 'countdown'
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
  let resolveOutcome: (o: RoundOutcome) => void = () => {}
  const outcome = new Promise<RoundOutcome>((resolve) => {
    resolveOutcome = resolve
  })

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
      const playStart = introMs + COUNTDOWN_MS
      if (logical < introMs) phase = 'intro'
      else if (logical < playStart) phase = 'countdown'
      else if (logical < playStart + durationMs) phase = 'playing'
      else phase = 'summary'

      const aspect = view && view.h > 0 ? view.w / view.h : 16 / 9
      prevJoints = currJoints
      currJoints = poses.map((pose, i) => {
        if (!pose || pose.length === 0) return null
        const raw = toJoints(pose)
        const smoother = smoothers[i] ?? smoothers[0]!
        return smoother.smooth(logical, raw)
      })
      const bodies = currJoints.map((joints, i) => {
        if (!joints) return null
        const raw = toJoints(poses[i] ?? [])
        return buildBodyFrame((i === 0 ? 0 : 1) as Slot, joints, raw, opts.baseline ?? null, aspect)
      })
      const frame: FrameInput = {
        tMs: Math.max(0, logical - playStart),
        dtMs: 16,
        aspect,
        bodies,
      }
      if (phase === 'playing') {
        state = def.step(state, frame, {
          rng,
          emit: (event) => {
            opts.onEvent?.(event)
          },
        })
        if (def.phase(state) === 'complete') phase = 'summary'
      }
      if (view) {
        const r = createRenderer(view.ctx, view.w, view.h)
        if (phase === 'intro') {
          r.text(def.rules.title, iso(0.5, 0.4, aspect), { size: 42 })
          r.text(def.rules.rule, iso(0.5, 0.52, aspect), { size: 22, color: '#d5dcf2' })
        } else if (phase === 'countdown') {
          const left = playStart - logical
          const n = Math.ceil(left / 1000)
          r.text(String(Math.max(1, n)), iso(0.5, 0.45, aspect), { size: 96 })
        } else {
          def.draw(state, frame, r)
        }
      }
      if (phase === 'summary') finish(logical)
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
