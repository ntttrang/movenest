import type { Activity, Score } from '@movenest/shared'
import type { LandmarkLike } from '../logic/angles'

export interface ActivityHud {
  label: string
  primary: string
  cue: string
  detail?: string
  color: string
}

export interface ActivityModule<S> {
  id: string
  label: string
  /** Domain activity written into SessionResult. */
  activityFor(state: S, playerIndex: number): Activity
  init(playerCount: number, nowMs: number): S
  step(state: S, poses: LandmarkLike[][], nowMs: number): S
  /** Score for one player, or null if nothing to save. */
  result(state: S, playerIndex: number): Score | null
  hud(state: S): ActivityHud[]
  /** Optional overlay (targets, yoga guides). Drawn after the skeleton. */
  draw?(
    ctx: CanvasRenderingContext2D,
    state: S,
    width: number,
    height: number,
  ): void
  /** True when a timed round should auto-save and stop. */
  isComplete?(state: S): boolean
}

export type { LandmarkLike }
