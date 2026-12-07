import { LM } from './landmarks'
import type { Baseline, BodyFrame, Joint } from './types'

export interface CalibrationState {
  samples: number
  sumL: number
  sumW: number
  sumHipY: number
  hipSamples: number
  sumShoulderY: number
  sumNoseY: number
  kneeL: number[]
  kneeR: number[]
  startedAtMs: number
}

export function createCalibration(nowMs: number): CalibrationState {
  return {
    samples: 0,
    sumL: 0,
    sumW: 0,
    sumHipY: 0,
    hipSamples: 0,
    sumShoulderY: 0,
    sumNoseY: 0,
    kneeL: [],
    kneeR: [],
    startedAtMs: nowMs,
  }
}

export function pushCalibrationSample(
  state: CalibrationState,
  body: BodyFrame,
): CalibrationState {
  const next = { ...state, kneeL: [...state.kneeL], kneeR: [...state.kneeR] }
  next.samples += 1
  next.sumL += body.L
  next.sumW += body.W
  next.sumShoulderY += body.shoulderCenter.y
  const nose = body.joints[LM.NOSE]
  if (nose && nose.v >= 0.5) next.sumNoseY += nose.y
  if (body.hipCenter) {
    next.sumHipY += body.hipCenter.y
    next.hipSamples += 1
  }
  const lk = body.joints[LM.LEFT_KNEE]
  const rk = body.joints[LM.RIGHT_KNEE]
  if (lk && lk.v >= 0.5) next.kneeL.push(lk.y)
  if (rk && rk.v >= 0.5) next.kneeR.push(rk.y)
  return next
}

export function finalizeBaseline(
  state: CalibrationState,
  nowMs: number,
): Baseline | null {
  if (state.samples < 8) return null
  const L0 = state.sumL / state.samples
  const W0 = Math.max(1e-4, state.sumW / state.samples)
  const avg = (arr: number[]) =>
    arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : null
  return {
    L0,
    W0,
    hipY: state.hipSamples > 0 ? state.sumHipY / state.hipSamples : null,
    shoulderY: state.sumShoulderY / state.samples,
    noseY: state.sumNoseY / state.samples,
    kneeY: (() => {
      const l = avg(state.kneeL)
      const r = avg(state.kneeR)
      if (l === null || r === null) return null
      return [l, r] as const
    })(),
    capturedAtMs: nowMs,
  }
}

export function jointsFromPose(
  pose: ReadonlyArray<{ x: number; y: number; visibility?: number }>,
): Joint[] {
  return pose.map((lm) => ({ x: lm.x, y: lm.y, v: lm.visibility ?? 1 }))
}
