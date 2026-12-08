/**
 * One-Euro filter for landmark smoothing (Casiez et al.).
 * Tuned for pose landmarks in normalized [0,1] space.
 */
export interface OneEuroParams {
  minCutoff: number
  beta: number
  dCutoff: number
}

export const DEFAULT_ONE_EURO: Readonly<OneEuroParams> = {
  minCutoff: 1.0,
  beta: 0.007,
  dCutoff: 1.0,
}

/** Faster tracking for wrists / hands so the basket keeps up. */
export const WRIST_ONE_EURO: Readonly<OneEuroParams> = {
  minCutoff: 1.5,
  beta: 0.08,
  dCutoff: 1.0,
}

/** MediaPipe pose indices that drive the steamer basket. */
export const FAST_JOINT_INDICES: ReadonlySet<number> = new Set([
  15, 16, // wrists
  17, 18, 19, 20, 21, 22, // hands
])

function smoothingFactor(te: number, cutoff: number): number {
  const r = 2 * Math.PI * cutoff * te
  return r / (r + 1)
}

function expSmooth(a: number, x: number, prev: number | null): number {
  return prev === null ? x : a * x + (1 - a) * prev
}

export class OneEuroFilter1D {
  private xPrev: number | null = null
  private dxPrev: number | null = null
  private tPrev: number | null = null

  constructor(private readonly params: OneEuroParams = DEFAULT_ONE_EURO) {}

  filter(tMs: number, x: number): number {
    if (this.tPrev === null) {
      this.tPrev = tMs
      this.xPrev = x
      this.dxPrev = 0
      return x
    }
    const te = Math.max(1e-3, (tMs - this.tPrev) / 1000)
    const dx = (x - (this.xPrev ?? x)) / te
    const aD = smoothingFactor(te, this.params.dCutoff)
    const dxHat = expSmooth(aD, dx, this.dxPrev)
    const cutoff = this.params.minCutoff + this.params.beta * Math.abs(dxHat)
    const a = smoothingFactor(te, cutoff)
    const xHat = expSmooth(a, x, this.xPrev)
    this.tPrev = tMs
    this.xPrev = xHat
    this.dxPrev = dxHat
    return xHat
  }

  reset(): void {
    this.xPrev = null
    this.dxPrev = null
    this.tPrev = null
  }
}

export type JointParamsMap = ReadonlyMap<number, OneEuroParams> | Readonly<Record<number, OneEuroParams>>

function paramsFor(
  map: JointParamsMap | undefined,
  index: number,
  fallback: OneEuroParams,
): OneEuroParams {
  if (!map) return fallback
  if (map instanceof Map) return map.get(index) ?? fallback
  return (map as Record<number, OneEuroParams>)[index] ?? fallback
}

export class LandmarkSmoother {
  private filters: Array<{ x: OneEuroFilter1D; y: OneEuroFilter1D }> = []

  constructor(
    private readonly params: OneEuroParams = DEFAULT_ONE_EURO,
    private readonly perJoint?: JointParamsMap,
  ) {}

  smooth(
    tMs: number,
    joints: ReadonlyArray<{ x: number; y: number; v?: number }>,
  ): Array<{ x: number; y: number; v: number }> {
    while (this.filters.length < joints.length) {
      const i = this.filters.length
      const p = paramsFor(this.perJoint, i, this.params)
      this.filters.push({
        x: new OneEuroFilter1D(p),
        y: new OneEuroFilter1D(p),
      })
    }
    return joints.map((j, i) => {
      const f = this.filters[i]!
      return {
        x: f.x.filter(tMs, j.x),
        y: f.y.filter(tMs, j.y),
        v: j.v ?? 1,
      }
    })
  }

  reset(): void {
    for (const f of this.filters) {
      f.x.reset()
      f.y.reset()
    }
  }
}

/** Default per-joint map: wrists/hands use WRIST_ONE_EURO. */
export function defaultJointParams(): Map<number, OneEuroParams> {
  const map = new Map<number, OneEuroParams>()
  for (const i of FAST_JOINT_INDICES) map.set(i, WRIST_ONE_EURO)
  return map
}
