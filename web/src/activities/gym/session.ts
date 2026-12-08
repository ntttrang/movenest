import { ACTIVITY_CATALOG, type ActivityKey, type CueId, type Score, type SessionMetrics } from '@movenest/shared'
import type { ActivityDefinition, SlotHud, StepCtx } from '../../engine/activity'
import { LM } from '../../engine/landmarks'
import type { BodyFrame, FrameInput, Joint } from '../../engine/types'
import { createJacksState, updateJacks, type JacksState } from '../../motion/jacks'
import { createJogState, updateJog, type JogState } from '../../motion/jog'
import {
  createShoulderDropState,
  updateShoulderDrop,
  type ShoulderDropState,
} from '../../motion/shoulderDrop'
import { createStillnessState, updateStillness, type StillnessState } from '../../motion/stillness'
import { toIso } from '../../render/renderer'
import {
  createCueArbiter,
  updateCueArbiter,
  type CueArbiterState,
  type CueCandidate,
} from './cueArbiter'

export type GymKind =
  | 'squat'
  | 'lunge'
  | 'jack'
  | 'knees'
  | 'hold'
  | 'knee-tap'
  | 'side-raise'
  | 'wall-push'
  | 'stand-plank'
  | 'hinge'

export const GYM_EXERCISE_KEYS: Record<string, GymKind> = {
  'exercise:squat': 'squat',
  'exercise:reverse-lunge': 'lunge',
  'exercise:jumping-jack': 'jack',
  'exercise:high-knees': 'knees',
  'exercise:squat-hold': 'hold',
  'exercise:knee-tap': 'knee-tap',
  'exercise:side-leg-raise': 'side-raise',
  'exercise:wall-push-up': 'wall-push',
  'exercise:standing-plank': 'stand-plank',
  'exercise:standing-hip-hinge': 'hinge',
}

/** Rest between blocks in a real workout. Shortened only when a fixture test passes `blockMs`. */
export const GYM_REST_MS = 10_000

export interface GymPace {
  blockMs: number
  restMs: number
  /** Runtime cap. A few seconds past the catalog length so the last block can commit. */
  durationMs: number
}

/**
 * Block length from the catalog minutes. `blockMsOverride` is the fixture/test
 * shortening (`?blockMs=` with `?camera=fixture:*`, or an explicit init config).
 */
export function gymPace(key: string, blockCount: number, blockMsOverride?: number): GymPace {
  const blocks = Math.max(1, blockCount)
  if (blockMsOverride != null && Number.isFinite(blockMsOverride) && blockMsOverride >= 200) {
    const blockMs = Math.round(blockMsOverride)
    const restMs = 400
    const playMs = blocks * blockMs + (blocks - 1) * restMs
    return { blockMs, restMs, durationMs: playMs + 5_000 }
  }
  const minutes = ACTIVITY_CATALOG[key as ActivityKey]?.minutes ?? 5
  const totalMs = minutes * 60_000
  const rests = Math.max(0, blocks - 1)
  const restMs = rests === 0 ? 0 : Math.min(GYM_REST_MS, Math.floor(totalMs / (rests * 5)))
  const blockMs = Math.max(1_000, Math.floor((totalMs - rests * restMs) / blocks))
  return { blockMs, restMs, durationMs: totalMs + 5_000 }
}

interface GymConfig {
  blockMs?: number
  durationMs?: number
}

interface BlockDef {
  key: ActivityKey
  title: string
}

const WAKE_UP: BlockDef[] = [
  { key: 'exercise:jumping-jack', title: 'Jumping jacks' },
  { key: 'exercise:squat', title: 'Squats' },
  { key: 'exercise:high-knees', title: 'High knees' },
  { key: 'exercise:reverse-lunge', title: 'Reverse lunges' },
  { key: 'exercise:squat-hold', title: 'Squat hold' },
]

const LEG_DAY: BlockDef[] = [
  { key: 'exercise:squat', title: 'Squats' },
  { key: 'exercise:reverse-lunge', title: 'Reverse lunges' },
  { key: 'exercise:squat-hold', title: 'Squat hold' },
  { key: 'exercise:jumping-jack', title: 'Jumping jacks' },
  { key: 'exercise:squat', title: 'Squats' },
  { key: 'exercise:reverse-lunge', title: 'Reverse lunges' },
]

const CARDIO: BlockDef[] = [
  { key: 'exercise:jumping-jack', title: 'Jumping jacks' },
  { key: 'exercise:high-knees', title: 'High knees' },
  { key: 'exercise:jumping-jack', title: 'Jumping jacks' },
  { key: 'exercise:high-knees', title: 'High knees' },
  { key: 'exercise:squat', title: 'Squats' },
]

const CORE: BlockDef[] = [
  { key: 'exercise:standing-plank', title: 'Standing plank' },
  { key: 'exercise:knee-tap', title: 'Knee taps' },
  { key: 'exercise:standing-hip-hinge', title: 'Hip hinges' },
  { key: 'exercise:wall-push-up', title: 'Wall push-ups' },
  { key: 'exercise:side-leg-raise', title: 'Side leg raises' },
]

const FAMILY: BlockDef[] = [
  { key: 'exercise:squat', title: 'Squats together' },
  { key: 'exercise:jumping-jack', title: 'Jacks together' },
  { key: 'exercise:knee-tap', title: 'Knee taps' },
  { key: 'exercise:wall-push-up', title: 'Wall push-ups' },
  { key: 'exercise:standing-plank', title: 'Standing plank' },
]

const WORKOUT_BLOCKS: Record<string, { title: string; blocks: BlockDef[]; coop: boolean }> = {
  'workout:wake-up-five': { title: 'Wake-Up Five', blocks: WAKE_UP, coop: false },
  'workout:leg-day-lite': { title: 'Leg Day Lite', blocks: LEG_DAY, coop: false },
  'workout:cardio-burst': { title: 'Cardio Burst', blocks: CARDIO, coop: false },
  'workout:core-builder': { title: 'Core Builder', blocks: CORE, coop: false },
  'workout:family-circuit': { title: 'Family Circuit', blocks: FAMILY, coop: true },
}

interface Baseline {
  hipY: number
  shoulderY: number
  kneeY: [number, number]
  L: number
  W: number
}

export interface ExerciseState {
  kind: GymKind
  reps: number
  holdMs: number
  bestHoldMs: number
  shoulderMs: number
  praised: boolean
  praiseUntil: number
  lastT: number
  baseline: Baseline | null
  drop: ShoulderDropState
  jog: JogState
  jacks: JacksState
  still: StillnessState
  cue: CueArbiterState
  cueText: string
  quietSince: number
  /** 1 while a tap, raise, push, or hinge is in its closed phase. */
  gesture: 0 | 1
  /** Shoulder-to-wrist length on the first extended frame. */
  reach0: number
}

export interface BlockScore {
  key: ActivityKey
  score: Score
  metrics?: SessionMetrics
}

export interface WorkoutState {
  title: string
  blocks: BlockDef[]
  index: number
  elapsed: number
  restMs: number
  /** Full rest after each block. `restMs` counts down from this. */
  restBudget: number
  blockMs: number
  paused: boolean
  lastT: number
  exercise: ExerciseState
  doneBlocks: BlockScore[]
  cueEvents: number
  done: boolean
  coop: boolean
  partner: ExerciseState | null
}

let keyQueue: string[] = []
let padSkip = false
let padPause = false
let keysWired = false
let prevPad = { skip: false, pause: false }

export function resetGymInput(): void {
  keyQueue = []
  padSkip = false
  padPause = false
  prevPad = { skip: false, pause: false }
}

export function pushGymKey(key: string): void {
  keyQueue.push(key)
}

export function pushGymPad(input: { skip?: boolean; pause?: boolean }): void {
  if (input.skip) padSkip = true
  if (input.pause) padPause = true
}

function ensureKeys(): void {
  if (keysWired || typeof window === 'undefined') return
  keysWired = true
  window.addEventListener('keydown', (event) => {
    keyQueue.push(event.key)
  })
}

function pollPads(): void {
  const pads = typeof navigator !== 'undefined' ? navigator.getGamepads?.() : null
  if (!pads) return
  let skip = false
  let pause = false
  for (const pad of pads) {
    if (!pad) continue
    if (pad.buttons[0]?.pressed) skip = true
    if (pad.buttons[1]?.pressed || pad.buttons[9]?.pressed) pause = true
  }
  if (skip && !prevPad.skip) padSkip = true
  if (pause && !prevPad.pause) padPause = true
  prevPad = { skip, pause }
}

function drainInput(): { skip: boolean; pause: boolean } {
  ensureKeys()
  pollPads()
  let skip = padSkip
  let pause = padPause
  padSkip = false
  padPause = false
  for (const key of keyQueue) {
    if (key === 'n' || key === 'N' || key === 'ArrowRight') skip = true
    if (key === 'p' || key === 'P' || key === ' ') pause = true
  }
  keyQueue = []
  return { skip, pause }
}

function asLandmarks(joints: readonly Joint[]) {
  return joints.map((j) => ({ x: j.x, y: j.y, visibility: j.v }))
}

function captureBaseline(body: BodyFrame): Baseline | null {
  const joints = body.joints
  const hipL = joints[LM.LEFT_HIP]
  const hipR = joints[LM.RIGHT_HIP]
  const shL = joints[LM.LEFT_SHOULDER]
  const shR = joints[LM.RIGHT_SHOULDER]
  const kL = joints[LM.LEFT_KNEE]
  const kR = joints[LM.RIGHT_KNEE]
  if (!hipL || !hipR || !shL || !shR || hipL.v < 0.45 || hipR.v < 0.45) return null
  const hipY = (hipL.y + hipR.y) / 2
  const shoulderY = (shL.y + shR.y) / 2
  const L = Math.hypot((shL.x + shR.x) / 2 - (hipL.x + hipR.x) / 2, shoulderY - hipY)
  const W = Math.hypot(shL.x - shR.x, shL.y - shR.y)
  if (!(L > 0.05) || !(W > 0.02)) return null
  return {
    hipY,
    shoulderY,
    kneeY: [kL?.y ?? hipY + L * 0.5, kR?.y ?? hipY + L * 0.5],
    L,
    W,
  }
}

export function createExercise(kind: GymKind): ExerciseState {
  return {
    kind,
    reps: 0,
    holdMs: 0,
    bestHoldMs: 0,
    shoulderMs: 0,
    praised: false,
    praiseUntil: 0,
    lastT: -1,
    baseline: null,
    drop: createShoulderDropState(),
    jog: createJogState(),
    jacks: createJacksState(),
    still: createStillnessState(),
    cue: createCueArbiter(),
    cueText: '',
    quietSince: 0,
    gesture: 0,
    reach0: 0,
  }
}

function metricsOf(state: ExerciseState): SessionMetrics {
  const cues: Partial<Record<CueId, number>> = {}
  for (const [id, n] of Object.entries(state.cue.counts)) {
    if (n > 0) cues[id] = n
  }
  return {
    cues,
    fallback: state.shoulderMs > 0 ? { shoulderMs: Math.round(state.shoulderMs) } : undefined,
  }
}

function jointDist(a: Joint | undefined, b: Joint | undefined): number {
  if (!a || !b || a.v < 0.45 || b.v < 0.45) return 99
  return Math.hypot(a.x - b.x, a.y - b.y)
}

function addScores(a: Score, b: Score): Score {
  if (a.kind === 'reps' && b.kind === 'reps') return { kind: 'reps', reps: a.reps + b.reps }
  if (a.kind === 'hold' && b.kind === 'hold') {
    return {
      kind: 'hold',
      bestHoldMs: a.bestHoldMs + b.bestHoldMs,
      avgAccuracy: (a.avgAccuracy + b.avgAccuracy) / 2,
    }
  }
  return a
}

export function exerciseScore(state: ExerciseState): Score {
  if (state.kind === 'hold' || state.kind === 'stand-plank') {
    return {
      kind: 'hold',
      bestHoldMs: Math.round(state.bestHoldMs),
      avgAccuracy: state.holdMs > 0 ? 1 : 0,
    }
  }
  return { kind: 'reps', reps: state.reps }
}

export function stepExercise(
  state: ExerciseState,
  frame: FrameInput,
  ctx: StepCtx,
  slot: 0 | 1 = 0,
): ExerciseState {
  const dt = state.lastT >= 0 ? Math.max(0, frame.tMs - state.lastT) : 0
  const body = frame.bodies[slot]
  let next: ExerciseState = { ...state, lastT: frame.tMs }
  if (!body) return next
  const baseline = state.baseline ?? captureBaseline(body)
  if (!baseline) return { ...next, baseline }
  next = { ...next, baseline }

  const joints = body.joints
  const hipL = joints[LM.LEFT_HIP]
  const hipR = joints[LM.RIGHT_HIP]
  const shL = joints[LM.LEFT_SHOULDER]
  const shR = joints[LM.RIGHT_SHOULDER]
  const hipsUsable = !!hipL && !!hipR && hipL.v >= 0.45 && hipR.v >= 0.45
  const hipY = hipsUsable ? (hipL.y + hipR.y) / 2 : null
  const shoulderY = shL && shR ? (shL.y + shR.y) / 2 : null
  const candidates: CueCandidate[] = []

  if (state.kind === 'squat' || state.kind === 'hold') {
    const drop = updateShoulderDrop(
      state.drop,
      {
        hipY,
        hipY0: baseline.hipY,
        shoulderY,
        shoulderY0: baseline.shoulderY,
        L0: baseline.L,
        hipsUsable,
      },
      frame.tMs,
      { beginner: true },
    )
    next.drop = drop.state
    if (drop.output.source === 'shoulder') {
      next.shoulderMs += dt
      candidates.push({
        id: 'shoulder',
        priority: 9,
        text: 'Counting from shoulders',
      })
    }
    const signal = drop.output.signal
    if (state.kind === 'squat' && drop.output.repCompleted) next.reps += 1
    if (state.kind === 'squat' && signal > 0.08 && signal < 0.25 && !drop.output.active) {
      candidates.push({ id: 'sit_lower', priority: 4, text: 'Sit lower' })
    }
    const kL = joints[LM.LEFT_KNEE]
    const kR = joints[LM.RIGHT_KNEE]
    if (kL && kR && hipsUsable && hipL && hipR) {
      const kneeSpan = Math.abs(kL.x - kR.x)
      const hipSpan = Math.abs(hipL.x - hipR.x)
      if (kneeSpan < hipSpan * 0.75) {
        candidates.push({ id: 'knees_out', priority: 6, text: 'Knees out' })
      }
    }
    if (state.kind === 'hold') {
      const still = updateStillness(state.still, asLandmarks(joints), baseline.L, frame.tMs, {
        beginner: true,
      })
      next.still = still.state
      const deep = signal >= 0.25 && drop.output.active
      if (deep && still.output.still && !still.output.moving) {
        next.holdMs += dt
        next.bestHoldMs = Math.max(next.bestHoldMs, next.holdMs)
      } else if (!deep) {
        next.holdMs = 0
      }
      if (signal < 0.2) candidates.push({ id: 'sit_lower', priority: 4, text: 'Sit lower' })
      if (still.output.moving) {
        candidates.push({ id: 'stay_still', priority: 5, text: 'Hold still' })
      }
    }
    if (state.kind === 'squat' && next.reps >= 3 && !state.praised) {
      next.praised = true
      next.praiseUntil = frame.tMs + 2000
    }
    if (frame.tMs < next.praiseUntil) {
      candidates.push({ id: 'nice_depth', priority: 8, text: 'Nice depth!' })
    }
  } else if (
    state.kind === 'knee-tap' ||
    state.kind === 'side-raise' ||
    state.kind === 'wall-push' ||
    state.kind === 'stand-plank' ||
    state.kind === 'hinge'
  ) {
    const close = () => {
      if (state.gesture === 1) {
        next.gesture = 0
        next.reps += 1
      }
    }
    if (state.kind === 'knee-tap') {
      const tap = Math.min(
        jointDist(joints[LM.LEFT_WRIST], joints[LM.RIGHT_KNEE]),
        jointDist(joints[LM.RIGHT_WRIST], joints[LM.LEFT_KNEE]),
      )
      if (tap < baseline.L * 0.35) next.gesture = 1
      else close()
    } else if (state.kind === 'side-raise') {
      const left = joints[LM.LEFT_ANKLE]
      const right = joints[LM.RIGHT_ANKLE]
      const out = Math.max(
        left && hipL ? Math.abs(left.x - hipL.x) : 0,
        right && hipR ? Math.abs(right.x - hipR.x) : 0,
      )
      if (out > baseline.L * 0.45) next.gesture = 1
      else close()
      if (out > 0 && out < baseline.L * 0.3) {
        candidates.push({ id: 'feet_wider', priority: 4, text: 'Lift the leg out' })
      }
    } else if (state.kind === 'wall-push' || state.kind === 'stand-plank') {
      const reach =
        (jointDist(joints[LM.LEFT_SHOULDER], joints[LM.LEFT_WRIST]) +
          jointDist(joints[LM.RIGHT_SHOULDER], joints[LM.RIGHT_WRIST])) /
        2
      const wristY =
        ((joints[LM.LEFT_WRIST]?.y ?? baseline.shoulderY) + (joints[LM.RIGHT_WRIST]?.y ?? baseline.shoulderY)) / 2
      if (next.reach0 === 0 && reach < 90) next.reach0 = reach
      const straight = next.reach0 || reach
      if (state.kind === 'wall-push') {
        if (reach < straight * 0.65) next.gesture = 1
        else if (reach > straight * 0.88) close()
        if (next.gesture === 0 && reach > straight * 0.75) {
          candidates.push({ id: 'go_lower', priority: 4, text: 'Bend the elbows' })
        }
      } else {
        const forward = Math.abs(wristY - baseline.shoulderY) < baseline.L * 0.4 && reach > baseline.L * 0.35
        const still = updateStillness(state.still, asLandmarks(joints), baseline.L, frame.tMs, { beginner: true })
        next.still = still.state
        if (forward && still.output.still && !still.output.moving) {
          next.holdMs += dt
          next.bestHoldMs = Math.max(next.bestHoldMs, next.holdMs)
        } else if (!forward) {
          next.holdMs = 0
          candidates.push({ id: 'body_line', priority: 4, text: 'Arms to the wall' })
        }
        if (still.output.moving) candidates.push({ id: 'stay_still', priority: 5, text: 'Hold still' })
      }
    } else {
      const shoulderNow = shoulderY ?? baseline.shoulderY
      const fold = (shoulderNow - baseline.shoulderY) / baseline.L
      const hipFold = hipY !== null ? (hipY - baseline.hipY) / baseline.L : 0
      if (fold > 0.22 && hipFold < 0.15) next.gesture = 1
      else if (fold < 0.08) close()
      if (hipFold > 0.15) candidates.push({ id: 'hinge_hips', priority: 5, text: 'Hinge from the hips' })
      if (fold < 0.12) candidates.push({ id: 'go_lower', priority: 4, text: 'Fold forward' })
    }
  } else if (state.kind === 'jack') {
    const jacks = updateJacks(state.jacks, asLandmarks(joints), baseline.W)
    next.jacks = jacks.state
    if (jacks.output.repCompleted) next.reps += 1
    if (jacks.output.pose !== 'open') {
      candidates.push({ id: 'arms_up', priority: 4, text: 'Arms up' })
    }
  } else {
    const kL = joints[LM.LEFT_KNEE]
    const kR = joints[LM.RIGHT_KNEE]
    const kneesUsable = !!kL && !!kR && kL.v >= 0.45 && kR.v >= 0.45
    const jog = updateJog(
      state.jog,
      {
        kneeY: [kL?.y ?? null, kR?.y ?? null] as [number | null, number | null],
        kneeYRest: baseline.kneeY,
        shoulderY,
        L0: baseline.L,
        kneesUsable,
      },
      frame.tMs,
    )
    next.jog = jog.state
    if (next.quietSince === 0) next.quietSince = frame.tMs
    if (jog.output.step) {
      next.reps += 1
      next.quietSince = frame.tMs
    }
    const quietFor = frame.tMs - next.quietSince
    if (state.kind === 'lunge' && quietFor > 800) {
      candidates.push({ id: 'step_back', priority: 4, text: 'Step back' })
    }
    if (state.kind === 'knees' && jog.output.step && !jog.output.highKnees) {
      candidates.push({ id: 'knees_higher', priority: 4, text: 'Knees higher' })
    }
    if (jog.output.source === 'shoulder') {
      next.shoulderMs += dt
      candidates.push({
        id: 'shoulder',
        priority: 9,
        text: 'Counting from shoulders',
      })
    }
  }

  const cue = updateCueArbiter(next.cue, candidates, frame.tMs)
  next.cue = cue.state
  next.cueText = cue.text
  if (cue.speak && cue.text) {
    ctx.emit({ type: 'cue', slot, cue: cue.text, speak: true })
  }
  paintCue(cue.text)
  return next
}

function paintCue(text: string): void {
  if (typeof document === 'undefined') return
  const stage = document.getElementById('stage')
  if (!stage) return
  let el = document.getElementById('gym-cue')
  if (!el) {
    el = document.createElement('p')
    el.id = 'gym-cue'
    stage.appendChild(el)
  }
  el.textContent = text
}

function paintSummary(state: WorkoutState): void {
  if (typeof document === 'undefined') return
  const stage = document.getElementById('stage')
  if (!stage) return
  let el = document.getElementById('workout-summary')
  if (!el) {
    el = document.createElement('div')
    el.id = 'workout-summary'
    stage.appendChild(el)
  }
  const lines = state.doneBlocks
    .map((b) => {
      const score = b.score
      const n = score.kind === 'reps' ? `${score.reps} reps` : score.kind === 'hold' ? `${Math.round(score.bestHoldMs)} ms` : ''
      return `${b.key} ${n}`
    })
    .join(' · ')
  el.textContent = `${state.title}: ${state.doneBlocks.length}/${state.blocks.length}. ${lines}`
}

function drawDepth(state: ExerciseState, frame: FrameInput, r: { line: (a: { x: number; y: number }, b: { x: number; y: number }, o?: { color?: string; width?: number }) => void }): void {
  const base = state.baseline
  if (!base || (state.kind !== 'squat' && state.kind !== 'hold')) return
  const y = base.hipY + 0.35 * base.L
  const a = toIso({ x: 0.25, y }, frame.aspect || 1)
  const b = toIso({ x: 0.75, y }, frame.aspect || 1)
  r.line(a, b, { color: '#ffb020', width: 3 })
}

function hudOf(label: string, primary: string, cue: string, detail?: string): SlotHud {
  return { label, primary, cue, detail, color: '#3dd6c6' }
}

const EXERCISE_TITLES: Record<GymKind, { title: string; rule: string }> = {
  squat: { title: 'Squats', rule: 'Sit until your hips cross the line, then stand tall.' },
  lunge: { title: 'Reverse lunge', rule: 'Step one foot back, then the other.' },
  jack: { title: 'Jumping jacks', rule: 'Open your feet and reach overhead, then close.' },
  knees: { title: 'High knees', rule: 'Lift each knee above the hip line.' },
  hold: { title: 'Squat hold', rule: 'Sit to the line and hold still.' },
  'knee-tap': { title: 'Knee taps', rule: 'Touch each hand to the opposite knee.' },
  'side-raise': { title: 'Side leg raise', rule: 'Lift one leg out to the side, then the other.' },
  'wall-push': { title: 'Wall push-up', rule: 'Hands on the wall. Bend the elbows, then press back.' },
  'stand-plank': { title: 'Standing plank', rule: 'Arms to the wall and hold a still line. No floor plank.' },
  hinge: { title: 'Standing hip hinge', rule: 'Fold from the hips, then stand tall. No floor bridge.' },
}

export function exerciseDefinition(key: ActivityKey): ActivityDefinition<ExerciseState> {
  const kind = GYM_EXERCISE_KEYS[key]
  if (!kind) throw new Error(`Not a gym exercise: ${key}`)
  const copy = EXERCISE_TITLES[kind]
  return {
    key,
    framing: kind === 'wall-push' || kind === 'stand-plank' ? 'upper-body' : kind === 'hinge' ? 'hips-up' : 'full-body',
    players: { min: 1, max: 1 },
    durationMs: 20_000,
    rules: { title: copy.title, rule: copy.rule, demo: 'gym' },
    init: () => createExercise(kind),
    step: (state, frame, ctx) => stepExercise(state, frame, ctx, 0),
    draw: (state, frame, r) => drawDepth(state, frame, r),
    hud: (state) => [
      hudOf(
        copy.title,
        state.kind === 'hold' || state.kind === 'stand-plank'
          ? `${(state.bestHoldMs / 1000).toFixed(1)}s`
          : `${state.reps}`,
        state.cueText,
      ),
    ],
    phase: () => 'playing',
    result: (state) => ({ score: exerciseScore(state), metrics: metricsOf(state) }),
  }
}

function commitBlock(state: WorkoutState): WorkoutState {
  const block = state.blocks[state.index]
  if (!block) return state
  const solo = exerciseScore(state.exercise)
  const doneBlocks = [
    ...state.doneBlocks,
    {
      key: block.key,
      score: state.partner ? addScores(solo, exerciseScore(state.partner)) : solo,
      metrics: metricsOf(state.exercise),
    },
  ]
  const index = state.index + 1
  const done = index >= state.blocks.length
  const nextKind = GYM_EXERCISE_KEYS[state.blocks[index]?.key ?? ''] ?? 'squat'
  return {
    ...state,
    doneBlocks,
    index,
    elapsed: 0,
    restMs: done ? 0 : state.restBudget,
    exercise: createExercise(nextKind),
    partner: state.coop ? createExercise(nextKind) : null,
    cueEvents: state.cueEvents + Object.values(state.exercise.cue.counts).reduce((a, n) => a + n, 0),
    done,
  }
}

export function workoutDefinition(key: ActivityKey): ActivityDefinition<WorkoutState, GymConfig | undefined> {
  const spec = WORKOUT_BLOCKS[key]
  if (!spec) throw new Error(`Not a gym workout: ${key}`)
  const catalogPace = gymPace(key, spec.blocks.length)
  return {
    key,
    framing: 'full-body',
    players: { min: 1, max: spec.coop ? 2 : 1 },
    durationMs: catalogPace.durationMs,
    rules: {
      title: spec.title,
      rule: 'Follow each block. N or the bottom gamepad button skips. P or Start pauses.',
      demo: 'gym',
    },
    init: (ctx) => {
      const pace = gymPace(key, spec.blocks.length, ctx.config?.blockMs)
      return {
        title: spec.title,
        blocks: spec.blocks,
        index: 0,
        elapsed: 0,
        restMs: 0,
        restBudget: pace.restMs,
        blockMs: pace.blockMs,
        paused: false,
        lastT: -1,
        exercise: createExercise(GYM_EXERCISE_KEYS[spec.blocks[0]!.key] ?? 'squat'),
        doneBlocks: [],
        cueEvents: 0,
        done: false,
        coop: spec.coop,
        partner: spec.coop ? createExercise(GYM_EXERCISE_KEYS[spec.blocks[0]!.key] ?? 'squat') : null,
      }
    },
    step: (state, frame, ctx) => {
      if (state.done) return state
      const dt = state.lastT >= 0 ? Math.max(0, frame.tMs - state.lastT) : 0
      const input = drainInput()
      let next: WorkoutState = { ...state, lastT: frame.tMs }
      if (input.pause) next = { ...next, paused: !next.paused }
      if (next.paused && !input.skip) return next
      if (input.skip) {
        next = commitBlock(next)
        paintSummary(next)
        return next
      }
      if (next.restMs > 0) {
        const restMs = Math.max(0, next.restMs - dt)
        return { ...next, restMs }
      }
      next = {
        ...next,
        exercise: stepExercise(next.exercise, frame, ctx, 0),
        partner: next.partner ? stepExercise(next.partner, frame, ctx, 1) : null,
        elapsed: next.elapsed + dt,
      }
      if (next.elapsed >= next.blockMs) {
        next = commitBlock(next)
        paintSummary(next)
      }
      return next
    },
    draw: (state, frame, r) => drawDepth(state.exercise, frame, r),
    hud: (state) => {
      const block = state.blocks[state.index]
      const form = formScore(state)
      return [
        hudOf(
          state.title,
          state.done ? `${state.doneBlocks.length}/${state.blocks.length}` : `${state.index + 1}/${state.blocks.length}`,
          state.paused ? 'Paused' : state.restMs > 0 ? 'Rest' : state.exercise.cueText,
          state.done
            ? `${state.doneBlocks.length} blocks · form ${Math.round(form * 100)}%`
            : block?.title,
        ),
      ]
    },
    phase: (state) => (state.done ? 'complete' : 'playing'),
    result: (state) => {
      const reps = state.doneBlocks.reduce((sum, b) => sum + (b.score.kind === 'reps' ? b.score.reps : 0), 0)
      const holdMs = state.doneBlocks.reduce(
        (sum, b) => sum + (b.score.kind === 'hold' ? b.score.bestHoldMs : 0),
        0,
      )
      return {
        score: {
          kind: 'workout',
          blocksDone: state.doneBlocks.length,
          blocksTotal: state.blocks.length,
          reps,
          holdMs: Math.round(holdMs),
          formScore: formScore(state),
        },
        blocks: state.doneBlocks,
      }
    },
  }
}

function formScore(state: WorkoutState): number {
  const penalty = state.cueEvents / Math.max(1, state.blocks.length * 4)
  return Math.max(0, Math.min(1, 1 - penalty))
}

export function isGymKey(key: string): boolean {
  return key in GYM_EXERCISE_KEYS || key in WORKOUT_BLOCKS
}

export function gymDefinition(key: ActivityKey): ActivityDefinition<ExerciseState | WorkoutState> {
  if (key in WORKOUT_BLOCKS) return workoutDefinition(key)
  return exerciseDefinition(key)
}
