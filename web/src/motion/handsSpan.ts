import type { LandmarkLike } from '../logic/angles'
import { LM, visible } from '../engine/landmarks'
import type { Vec2 } from './colliders'

export interface HandsSpanConfig {
  minVisibility?: number
  minWidthL?: number
  maxWidthL?: number
}

export interface HandsSpan {
  center: Vec2
  width: number
  valid: boolean
  /** Top edge Y of the basket (center.y − small pad). */
  topY: number
}

export interface HandsSpanState {
  prevObjectY: number | null
}

export function createHandsSpanState(): HandsSpanState {
  return { prevObjectY: null }
}

/**
 * Basket from wrists: center = midpoint; width = clamp(‖wL−wR‖, 0.5 L, 2.0 L).
 */
export function handsSpan(
  pose: LandmarkLike[],
  L: number,
  config: HandsSpanConfig = {},
): HandsSpan {
  const minVis = config.minVisibility ?? 0.5
  const minW = (config.minWidthL ?? 0.5) * Math.max(L, 0)
  const maxW = (config.maxWidthL ?? 2.0) * Math.max(L, 0)
  const wL = pose[LM.LEFT_WRIST]
  const wR = pose[LM.RIGHT_WRIST]

  if (!visible(wL, minVis) || !visible(wR, minVis)) {
    return {
      center: { x: 0.5, y: 0.5 },
      width: minW,
      valid: false,
      topY: 0.5,
    }
  }

  const center = { x: (wL.x + wR.x) / 2, y: (wL.y + wR.y) / 2 }
  const raw = Math.hypot(wL.x - wR.x, wL.y - wR.y)
  const width = Math.min(maxW, Math.max(minW, raw))
  const topY = center.y - 0.02 * Math.max(L, 0.1)

  return { center, width, valid: true, topY }
}

/**
 * Catch when an object crosses the basket top edge moving down
 * and its x is within the basket half-width.
 */
export function updateHandsSpanCatch(
  state: HandsSpanState,
  span: HandsSpan,
  object: Vec2,
): { state: HandsSpanState; caught: boolean } {
  const prevY = state.prevObjectY
  let caught = false
  if (span.valid && prevY !== null) {
    const crossing = prevY <= span.topY && object.y > span.topY
    const inX = Math.abs(object.x - span.center.x) <= span.width / 2
    if (crossing && inX) caught = true
  }
  return {
    state: { prevObjectY: object.y },
    caught,
  }
}
