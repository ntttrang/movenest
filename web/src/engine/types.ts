import type { LandmarkLike } from '../logic/angles'

export type { LandmarkLike }

export type Slot = 0 | 1
export interface Vec2 {
  x: number
  y: number
}

/** Screen-space joint after mirroring; v = visibility. */
export interface Joint extends Vec2 {
  v: number
}

export interface Baseline {
  L0: number
  W0: number
  hipY: number | null
  shoulderY: number
  noseY: number
  kneeY: readonly [number, number] | null
  capturedAtMs: number
}

export interface RegionVisibility {
  head: boolean
  arms: boolean
  hips: boolean
  knees: boolean
  ankles: boolean
}

export interface BodyFrame {
  slot: Slot
  joints: readonly Joint[]
  raw: readonly Joint[]
  L: number
  W: number
  hipCenter: Vec2 | null
  shoulderCenter: Vec2
  regions: RegionVisibility
  baseline: Baseline | null
}

export interface FrameInput {
  tMs: number
  dtMs: number
  aspect: number
  bodies: readonly (BodyFrame | null)[]
  /** Set by the activity runtime so games can specialize intro/practice. */
  runtimePhase?: RuntimePhase
}

export type FramingRequirement =
  | 'full-body'
  | 'hips-up'
  | 'upper-body'
  | 'side-floor'
  | 'none'

export type ActivityPhase = 'playing' | 'complete'

export type RuntimePhase =
  | 'intro'
  | 'practice'
  | 'countdown'
  | 'playing'
  | 'summary'
  | 'done'

export interface SlotInfo {
  slot: Slot
  playerId: string
  name: string
  color: string
  kind: 'human' | 'ai'
}

export interface PoseMetrics {
  midShoulder: { x: number; y: number } | null
  midHip: { x: number; y: number } | null
  torsoLength: number | null
  torsoCenterX: number | null
}

export type DuckJumpMove = 'duck' | 'jump' | null

export interface FramingStatus {
  ok: boolean
  missing: Array<'shoulders' | 'hips' | 'knees' | 'ankles'>
  message: string | null
}
