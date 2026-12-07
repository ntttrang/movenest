export const STILL_ENERGY_THRESHOLD = 0.012

/** Mean landmark travel is compared against this to decide the player is standing still. */
export function isStill(energy: number, threshold = STILL_ENERGY_THRESHOLD): boolean {
  return energy <= threshold
}

export function clamp01(n: number): number {
  return Math.min(1, Math.max(0, n))
}
