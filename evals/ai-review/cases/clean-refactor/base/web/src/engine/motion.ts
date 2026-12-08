/** Mean landmark travel is compared against this to decide the player is standing still. */
export function isStill(energy: number, threshold = 0.012): boolean {
  return energy <= threshold
}

export function clamp01(n: number): number {
  return n < 0 ? 0 : n > 1 ? 1 : n
}
