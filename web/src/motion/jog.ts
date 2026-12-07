/** Knee-lift jog-in-place with shoulder-bounce fallback (roadmap §4). */

export const JOG_KNEE_LIFT = 0.25
export const JOG_HIGH_KNEE_LIFT = 0.45
export const JOG_SHOULDER_AMP = 0.03
export const JOG_SHOULDER_HZ_MIN = 1.5
export const JOG_SHOULDER_HZ_MAX = 4
export const JOG_CADENCE_WINDOW_MS = 2000
export const JOG_MIN_CADENCE = 1.5

export interface JogConfig {
  kneeLift?: number
  shoulderAmp?: number
  windowMs?: number
}

export interface JogState {
  /** Last side that counted a step: 0 left, 1 right, null none. */
  lastSide: 0 | 1 | null
  leftLifted: boolean
  rightLifted: boolean
  /** Timestamps of recent steps. */
  stepTimesMs: number[]
  /** Recent mid-shoulder Y for bounce fallback. */
  shoulderY: Array<{ tMs: number; y: number }>
  usingShoulderFallback: boolean
}

export interface JogOutput {
  /** steps/s over the window. */
  cadence: number
  step: boolean
  side: 0 | 1 | null
  jogging: boolean
  highKnees: boolean
  source: 'knee' | 'shoulder' | 'none'
}

export function createJogState(): JogState {
  return {
    lastSide: null,
    leftLifted: false,
    rightLifted: false,
    stepTimesMs: [],
    shoulderY: [],
    usingShoulderFallback: false,
  }
}

export function kneeLiftSignal(kneeYRest: number, kneeY: number, L0: number): number {
  if (!(L0 > 1e-6)) return 0
  return (kneeYRest - kneeY) / L0
}

function cadenceFromSteps(stepTimesMs: number[], nowMs: number, windowMs: number): number {
  const recent = stepTimesMs.filter((t) => nowMs - t <= windowMs)
  if (recent.length < 2) return recent.length > 0 ? 1 / (windowMs / 1000) : 0
  const span = (recent[recent.length - 1]! - recent[0]!) / 1000
  if (span <= 1e-6) return 0
  return (recent.length - 1) / span
}

/**
 * Shoulder bounce fallback: amplitude > 0.03 L at 1.5–4 Hz via zero-crossings
 * of demeaned shoulder Y.
 */
export function shoulderBounceCadence(
  samples: Array<{ tMs: number; y: number }>,
  L0: number,
  nowMs: number,
  windowMs = JOG_CADENCE_WINDOW_MS,
  ampThreshold = JOG_SHOULDER_AMP,
): number {
  const recent = samples.filter((s) => nowMs - s.tMs <= windowMs)
  if (recent.length < 6 || !(L0 > 1e-6)) return 0
  const mean = recent.reduce((a, s) => a + s.y, 0) / recent.length
  const norm = recent.map((s) => (s.y - mean) / L0)
  const peak = Math.max(...norm.map(Math.abs))
  if (peak < ampThreshold) return 0

  let crossings = 0
  for (let i = 1; i < norm.length; i++) {
    if (norm[i - 1]! === 0) continue
    if (norm[i - 1]! < 0 !== norm[i]! < 0) crossings += 1
  }
  const span = (recent[recent.length - 1]!.tMs - recent[0]!.tMs) / 1000
  if (span <= 1e-6) return 0
  // Two zero-crossings ≈ one cycle; treat as steps ≈ 2 * Hz.
  const hz = crossings / 2 / span
  if (hz < JOG_SHOULDER_HZ_MIN || hz > JOG_SHOULDER_HZ_MAX) return 0
  return hz * 2
}

export interface JogSample {
  /** Left/right knee Y; null when cropped. */
  kneeY: readonly [number | null, number | null]
  kneeYRest: readonly [number, number] | null
  shoulderY: number | null
  L0: number
  kneesUsable: boolean
}

export function updateJog(
  state: JogState,
  sample: JogSample,
  nowMs: number,
  config: JogConfig = {},
): { state: JogState; output: JogOutput } {
  const liftThresh = config.kneeLift ?? JOG_KNEE_LIFT
  const windowMs = config.windowMs ?? JOG_CADENCE_WINDOW_MS
  const amp = config.shoulderAmp ?? JOG_SHOULDER_AMP

  let {
    lastSide,
    leftLifted,
    rightLifted,
    stepTimesMs,
    shoulderY,
    usingShoulderFallback,
  } = state

  stepTimesMs = stepTimesMs.filter((t) => nowMs - t <= windowMs)
  shoulderY = shoulderY.filter((s) => nowMs - s.tMs <= windowMs)
  if (sample.shoulderY !== null) {
    shoulderY = [...shoulderY, { tMs: nowMs, y: sample.shoulderY }]
  }

  let step = false
  let side: 0 | 1 | null = null
  let source: JogOutput['source'] = 'none'
  let highKnees = false

  if (sample.kneesUsable && sample.kneeYRest) {
    usingShoulderFallback = false
    const lifts: [number, number] = [
      sample.kneeY[0] !== null
        ? kneeLiftSignal(sample.kneeYRest[0], sample.kneeY[0], sample.L0)
        : 0,
      sample.kneeY[1] !== null
        ? kneeLiftSignal(sample.kneeYRest[1], sample.kneeY[1], sample.L0)
        : 0,
    ]
    highKnees = lifts[0] >= JOG_HIGH_KNEE_LIFT || lifts[1] >= JOG_HIGH_KNEE_LIFT

    const trySide = (s: 0 | 1, lifted: boolean, setLifted: (v: boolean) => void) => {
      if (lifts[s]! > liftThresh) {
        if (!lifted && lastSide !== s) {
          step = true
          side = s
          lastSide = s
          stepTimesMs = [...stepTimesMs, nowMs]
          source = 'knee'
        }
        setLifted(true)
      } else if (lifts[s]! < liftThresh * 0.5) {
        setLifted(false)
      }
    }

    trySide(0, leftLifted, (v) => {
      leftLifted = v
    })
    trySide(1, rightLifted, (v) => {
      rightLifted = v
    })
  } else {
    usingShoulderFallback = true
    const cad = shoulderBounceCadence(shoulderY, sample.L0, nowMs, windowMs, amp)
    // Approximate steps from cadence growth vs previous count.
    const expected = Math.floor(cad * (windowMs / 1000))
    while (stepTimesMs.length < expected) {
      stepTimesMs = [...stepTimesMs, nowMs]
      step = true
      source = 'shoulder'
    }
  }

  const cadence = usingShoulderFallback
    ? shoulderBounceCadence(shoulderY, sample.L0, nowMs, windowMs, amp)
    : cadenceFromSteps(stepTimesMs, nowMs, windowMs)

  return {
    state: {
      lastSide,
      leftLifted,
      rightLifted,
      stepTimesMs,
      shoulderY,
      usingShoulderFallback,
    },
    output: {
      cadence,
      step,
      side,
      jogging: cadence >= JOG_MIN_CADENCE,
      highKnees,
      source: source === 'none' && usingShoulderFallback ? 'shoulder' : source,
    },
  }
}
