import type { LandmarkLike } from '../logic/angles'

export type { LandmarkLike }

export interface PoseMetrics {
  midShoulder: { x: number; y: number } | null
  midHip: { x: number; y: number } | null
  /** Mid-shoulder → mid-hip length in normalized coords. */
  torsoLength: number | null
  torsoCenterX: number | null
}

export type DuckJumpMove = 'duck' | 'jump' | null

export interface FramingStatus {
  ok: boolean
  missing: Array<'shoulders' | 'hips' | 'knees' | 'ankles'>
  message: string | null
}
