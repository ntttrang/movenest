import type { ActivityKey, Difficulty, Score, SessionMetrics } from '@movenest/shared'
import type { Rng } from './rng'
import type {
  ActivityPhase,
  BodyFrame,
  FramingRequirement,
  FrameInput,
  Slot,
  SlotInfo,
  Vec2,
} from './types'

export type DemoAnimationId =
  | 'catch'
  | 'bonk'
  | 'freeze'
  | 'squat'
  | 'reach'
  | 'dodge'
  | 'paddle'
  | 'stack'
  | 'rain'
  | 'lantern'
  | 'order'
  | 'weave'
  | 'comet'
  | 'rooftop'
  | 'pose'
  | 'gym'
  | 'breath'

export interface RuleCard {
  title: string
  rule: string
  demo: DemoAnimationId
}

export interface InitCtx<Cfg> {
  seed: number
  slots: readonly SlotInfo[]
  difficulty: Difficulty
  config: Cfg
  nowMs: number
}

export interface AiAction {
  jump: boolean
  duck: boolean
  steer: number
}

export type ActivityEvent =
  | { type: 'point'; slot: Slot; delta: number; at?: Vec2 }
  | { type: 'rep'; slot: Slot; quality?: number }
  | { type: 'cue'; slot: Slot; cue: string; speak: boolean }
  | { type: 'hold'; slot: Slot; state: 'start' | 'break' | 'complete' }
  | { type: 'sfx'; sound: string; pan?: number }
  | { type: 'marker'; slot: Slot; name: string }

export interface StepCtx {
  rng: Rng
  emit(event: ActivityEvent): void
  ai?(slot: Slot): AiAction
}

export interface SlotHud {
  label: string
  primary: string
  cue: string
  detail?: string
  color: string
}

export interface BlockResult {
  key: ActivityKey
  score: Score
  metrics?: SessionMetrics
}

export interface SlotResult {
  score: Score
  metrics?: SessionMetrics
  /** Per-block exercise results for a workout session. */
  blocks?: readonly BlockResult[]
}

export interface ActivityDefinition<S, Cfg = undefined> {
  readonly key: ActivityKey
  readonly framing: FramingRequirement
  readonly players: { min: 1 | 2; max: 1 | 2; aiFill?: boolean }
  readonly rules: RuleCard
  readonly durationMs?: number
  init(ctx: InitCtx<Cfg>): S
  step(state: S, frame: FrameInput, ctx: StepCtx): S
  draw(state: S, frame: FrameInput, r: RendererLike): void
  hud(state: S): readonly SlotHud[]
  phase(state: S): ActivityPhase
  result(state: S, slot: Slot): SlotResult | null
}

/** Structural renderer so activity.ts does not import the canvas module. */
export interface RendererLike {
  readonly w: number
  readonly h: number
  readonly ctx: CanvasRenderingContext2D
  px(p: Vec2): Vec2
  len(units: number): number
  text(s: string, at: Vec2, o?: TextOpts): void
  line(a: Vec2, b: Vec2, o?: StrokeOpts): void
  ring(at: Vec2, r: number, progress01: number, o?: StrokeOpts): void
  sprite(id: string, at: Vec2, o?: SpriteOpts): void
  attach(id: string, body: BodyFrame, anchor: 'head' | 'hands'): void
  outline(segments: readonly OutlineSeg[]): void
  burst(at: Vec2, kind: string): void
}

export interface TextOpts {
  size?: number
  color?: string
  align?: CanvasTextAlign
}

export interface StrokeOpts {
  color?: string
  width?: number
}

export interface SpriteOpts {
  scale?: number
  rot?: number
  alpha?: number
}

export interface OutlineSeg {
  a: Vec2
  b: Vec2
  color: string
}

export interface RoundOutcome {
  key: ActivityKey
  seed: number
  startedAt: string
  endedAt: string
  perSlot: readonly (SlotResult | null)[]
  winner: Slot | 'tie' | null
}
