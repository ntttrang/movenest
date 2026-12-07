export interface BasketMemory {
  centerX: number
  topY: number
  width: number
  untilMs: number
}

/**
 * Keep the last good basket for `holdMs` when wrists drop out
 * (hands raised toward the camera).
 */
export function rememberBasket(
  prev: BasketMemory | null,
  next: { centerX: number; topY: number; width: number; valid: boolean } | null,
  tMs: number,
  holdMs = 300,
): BasketMemory | null {
  if (next?.valid) {
    return {
      centerX: next.centerX,
      topY: next.topY,
      width: next.width,
      untilMs: tMs + holdMs,
    }
  }
  if (prev && tMs <= prev.untilMs) return prev
  return null
}

export function crossesBasket(
  prevY: number | null,
  y: number,
  x: number,
  basket: BasketMemory | null,
): boolean {
  if (!basket || prevY === null) return false
  const crossing = prevY <= basket.topY && y > basket.topY
  const inX = Math.abs(x - basket.centerX) <= basket.width / 2
  return crossing && inX
}
