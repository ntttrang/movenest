import type { LandmarkLike } from '../logic/angles'
import {
  checkFraming as engineCheckFraming,
  LM,
  visible,
} from '../engine/landmarks'
import type { FramingRequirement, FramingStatus } from '../engine/types'

export type { FramingRequirement, FramingStatus }

export interface FramingExtras {
  /** Body bbox height as fraction of frame (0..1). */
  bboxHeight?: number
  /** Body bbox center x (0..1). */
  centerX?: number
  /** Frame aspect (width/height). */
  aspect?: number
  /** Mean luma of a downsample (0..1). */
  meanLuma?: number
  requirement?: FramingRequirement
}

export interface FramingResult extends FramingStatus {
  bboxOk: boolean
  centerOk: boolean
  lightingOk: boolean
  sideOk: boolean
  messages: string[]
}

export const FRAMING_HEIGHT_MIN = 0.45
export const FRAMING_HEIGHT_MAX = 0.92
export const FRAMING_CENTER_MIN = 0.15
export const FRAMING_CENTER_MAX = 0.85
export const FRAMING_LUMA_MIN = 0.25
export const FRAMING_SIDE_MAX_DEG = 30

/** Re-export engine check for Phase 1 callers. */
export const checkFramingEngine = engineCheckFraming

/**
 * Estimate axis-aligned bbox from usable landmarks.
 */
export function poseBBox(pose: LandmarkLike[], minVisibility = 0.45): {
  height: number
  centerX: number
} | null {
  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let maxY = -Infinity
  let any = false
  for (const p of pose) {
    if (!visible(p, minVisibility)) continue
    any = true
    minX = Math.min(minX, p.x)
    maxX = Math.max(maxX, p.x)
    minY = Math.min(minY, p.y)
    maxY = Math.max(maxY, p.y)
  }
  if (!any) return null
  return {
    height: maxY - minY,
    centerX: (minX + maxX) / 2,
  }
}

function shoulderHipAngleDeg(pose: LandmarkLike[], minVisibility: number): number | null {
  const ls = pose[LM.LEFT_SHOULDER]
  const rs = pose[LM.RIGHT_SHOULDER]
  const lh = pose[LM.LEFT_HIP]
  const rh = pose[LM.RIGHT_HIP]
  if (
    !visible(ls, minVisibility) ||
    !visible(rs, minVisibility) ||
    !visible(lh, minVisibility) ||
    !visible(rh, minVisibility)
  ) {
    return null
  }
  const sx = (ls.x + rs.x) / 2
  const sy = (ls.y + rs.y) / 2
  const hx = (lh.x + rh.x) / 2
  const hy = (lh.y + rh.y) / 2
  const dx = hx - sx
  const dy = hy - sy
  // Angle from horizontal in [0, 90]: 0 = side-lying, 90 = upright.
  return (Math.atan2(Math.abs(dy), Math.abs(dx)) * 180) / Math.PI
}

/**
 * Wrap/extend engine checkFraming with bbox height/center, lighting, side-floor.
 */
export function checkFraming(
  pose: LandmarkLike[] | undefined,
  extras: FramingExtras = {},
  minVisibility = 0.45,
): FramingResult {
  const base = engineCheckFraming(pose, minVisibility)
  const messages: string[] = []
  if (base.message) messages.push(base.message)

  const aspect = extras.aspect ?? 1
  const bbox =
    extras.bboxHeight !== undefined && extras.centerX !== undefined
      ? { height: extras.bboxHeight, centerX: extras.centerX }
      : pose
        ? poseBBox(pose, minVisibility)
        : null

  let bboxOk = true
  let centerOk = true
  if (bbox) {
    bboxOk =
      bbox.height >= FRAMING_HEIGHT_MIN && bbox.height <= FRAMING_HEIGHT_MAX
    if (bbox.height > FRAMING_HEIGHT_MAX) messages.push('step back')
    if (bbox.height < FRAMING_HEIGHT_MIN) messages.push('step closer')

    const lo = FRAMING_CENTER_MIN * aspect
    const hi = FRAMING_CENTER_MAX * aspect
    // When aspect=1 (normalized x), center is in 0..1.
    const cMin = aspect === 1 ? FRAMING_CENTER_MIN : lo
    const cMax = aspect === 1 ? FRAMING_CENTER_MAX : hi
    centerOk = bbox.centerX >= cMin && bbox.centerX <= cMax
    if (!centerOk) {
      messages.push(bbox.centerX < cMin ? 'step right' : 'step left')
    }
  }

  const lightingOk =
    extras.meanLuma === undefined ? true : extras.meanLuma > FRAMING_LUMA_MIN
  if (extras.meanLuma !== undefined && !lightingOk) messages.push('more light')

  let sideOk = true
  if (extras.requirement === 'side-floor' && pose) {
    const ang = shoulderHipAngleDeg(pose, minVisibility)
    sideOk = ang !== null && ang <= FRAMING_SIDE_MAX_DEG
    if (!sideOk) messages.push('turn sideways')
  }

  // Soften region checks for upper-body / hips-up requirements.
  let ok = base.ok && bboxOk && centerOk && lightingOk && sideOk
  if (extras.requirement === 'upper-body' && pose) {
    const hasShoulders =
      visible(pose[LM.LEFT_SHOULDER], minVisibility) &&
      visible(pose[LM.RIGHT_SHOULDER], minVisibility)
    ok = hasShoulders && centerOk && lightingOk && bboxOk
  } else if (extras.requirement === 'none') {
    ok = lightingOk
  }

  const unique = [...new Set(messages)]
  return {
    ...base,
    ok,
    bboxOk,
    centerOk,
    lightingOk,
    sideOk,
    message: unique[0] ?? null,
    messages: unique,
  }
}
