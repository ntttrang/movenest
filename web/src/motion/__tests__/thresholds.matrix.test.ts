import { describe, expect, it } from 'vitest'
import * as fc from 'fast-check'
import {
  DEFAULT_HYSTERESIS_DWELL_MS,
  DEFAULT_HYSTERESIS_REFRACTORY_MS,
  createHysteresisState,
  updateHysteresis,
} from '../hysteresis'
import {
  HIP_DROP_THETA_DOWN,
  HIP_DROP_THETA_UP,
  HIP_DROP_THETA_DOWN_BEGINNER,
  hipDropSignal,
} from '../hipDrop'
import {
  SHOULDER_DROP_THETA_DOWN,
  SHOULDER_DROP_THETA_UP,
  SHOULDER_SWITCH_IN_MS,
  SHOULDER_SWITCH_OUT_MS,
} from '../shoulderDrop'
import {
  STILLNESS_DELTA_MS,
  STILLNESS_AVG_MS,
  STILLNESS_THRESHOLD,
  STILLNESS_THRESHOLD_BEGINNER,
  STILLNESS_MOVING_THRESHOLD,
} from '../stillness'
import {
  MOTION_ENERGY_EMA_ALPHA,
  MOTION_ENERGY_DANCING,
  MOTION_ENERGY_FROZEN,
} from '../motionEnergy'
import { LATERAL_DEADZONE, LATERAL_LANE_HYSTERESIS, LATERAL_SCALE } from '../lateral'
import {
  JOG_KNEE_LIFT,
  JOG_HIGH_KNEE_LIFT,
  JOG_SHOULDER_AMP,
  JOG_MIN_CADENCE,
} from '../jog'
import {
  DUCK_TORSO_THRESHOLD,
  JUMP_TORSO_THRESHOLD,
  JUMP_ANKLE_THRESHOLD,
  DUCK_JUMP_REFRACTORY_MS,
} from '../duckJump'
import { ARM_PUMP_LOW, ARM_PUMP_HIGH, ARM_PUMP_MAX_CYCLE_MS } from '../armPump'
import {
  FRAMING_HEIGHT_MIN,
  FRAMING_HEIGHT_MAX,
  FRAMING_CENTER_MIN,
  FRAMING_CENTER_MAX,
  FRAMING_LUMA_MIN,
  FRAMING_SIDE_MAX_DEG,
} from '../framing'

/** Roadmap §4 constant lock — one assertion per threshold. */
const ROADMAP_CONSTANTS: Array<[string, number, number]> = [
  ['hysteresis.dwell', DEFAULT_HYSTERESIS_DWELL_MS, 120],
  ['hysteresis.refractory', DEFAULT_HYSTERESIS_REFRACTORY_MS, 250],
  ['hipDrop.thetaDown', HIP_DROP_THETA_DOWN, 0.35],
  ['hipDrop.thetaUp', HIP_DROP_THETA_UP, 0.12],
  ['hipDrop.thetaDownBeginner', HIP_DROP_THETA_DOWN_BEGINNER, 0.25],
  ['shoulderDrop.thetaDown', SHOULDER_DROP_THETA_DOWN, 0.3],
  ['shoulderDrop.thetaUp', SHOULDER_DROP_THETA_UP, 0.1],
  ['shoulderDrop.switchIn', SHOULDER_SWITCH_IN_MS, 300],
  ['shoulderDrop.switchOut', SHOULDER_SWITCH_OUT_MS, 500],
  ['stillness.deltaMs', STILLNESS_DELTA_MS, 250],
  ['stillness.avgMs', STILLNESS_AVG_MS, 500],
  ['stillness.threshold', STILLNESS_THRESHOLD, 0.12],
  ['stillness.beginner', STILLNESS_THRESHOLD_BEGINNER, 0.18],
  ['stillness.moving', STILLNESS_MOVING_THRESHOLD, 0.25],
  ['motionEnergy.alpha', MOTION_ENERGY_EMA_ALPHA, 0.3],
  ['motionEnergy.dancing', MOTION_ENERGY_DANCING, 1.2],
  ['motionEnergy.frozen', MOTION_ENERGY_FROZEN, 0.2],
  ['lateral.deadzone', LATERAL_DEADZONE, 0.03],
  ['lateral.laneHyst', LATERAL_LANE_HYSTERESIS, 0.04],
  ['lateral.scale', LATERAL_SCALE, 0.3],
  ['jog.kneeLift', JOG_KNEE_LIFT, 0.25],
  ['jog.highKnees', JOG_HIGH_KNEE_LIFT, 0.45],
  ['jog.shoulderAmp', JOG_SHOULDER_AMP, 0.03],
  ['jog.minCadence', JOG_MIN_CADENCE, 1.5],
  ['duckJump.duck', DUCK_TORSO_THRESHOLD, 0.35],
  ['duckJump.jump', JUMP_TORSO_THRESHOLD, 0.15],
  ['duckJump.ankle', JUMP_ANKLE_THRESHOLD, 0.1],
  ['duckJump.refractory', DUCK_JUMP_REFRACTORY_MS, 300],
  ['armPump.low', ARM_PUMP_LOW, -0.3],
  ['armPump.high', ARM_PUMP_HIGH, 0.4],
  ['armPump.maxCycle', ARM_PUMP_MAX_CYCLE_MS, 1500],
  ['framing.hMin', FRAMING_HEIGHT_MIN, 0.45],
  ['framing.hMax', FRAMING_HEIGHT_MAX, 0.92],
  ['framing.cMin', FRAMING_CENTER_MIN, 0.15],
  ['framing.cMax', FRAMING_CENTER_MAX, 0.85],
  ['framing.luma', FRAMING_LUMA_MIN, 0.25],
  ['framing.sideDeg', FRAMING_SIDE_MAX_DEG, 30],
]

describe('roadmap §4 threshold matrix', () => {
  it.each(ROADMAP_CONSTANTS)('%s = %s', (_name, actual, expected) => {
    expect(actual).toBe(expected)
  })

  it.each(
    Array.from({ length: 21 }, (_, i) => {
      const s = i / 20 // 0..1
      return [s, s >= HIP_DROP_THETA_DOWN] as const
    }),
  )('hipDrop enter gate s=%s → %s (dwell0)', (s, shouldEnter) => {
    const r = updateHysteresis(createHysteresisState(), s, 0, {
      thetaEnter: HIP_DROP_THETA_DOWN,
      thetaExit: HIP_DROP_THETA_UP,
      dwellMs: 0,
    })
    expect(r.output.active).toBe(shouldEnter)
  })

  it('property: hipDropSignal monotonic in hipY', () => {
    fc.assert(
      fc.property(
        fc.double({ min: 0, max: 1, noNaN: true }),
        fc.double({ min: 0, max: 1, noNaN: true }),
        fc.double({ min: 0.1, max: 1, noNaN: true }),
        (y1, y2, L0) => {
          const s1 = hipDropSignal(y1, 0.5, L0)
          const s2 = hipDropSignal(y2, 0.5, L0)
          return y1 <= y2 ? s1 <= s2 : s1 >= s2
        },
      ),
    )
  })

  it.each([10, 30, 60, 90, 120, 150, 180, 200, 250, 300] as const)(
    'dwell timing boundary at %sms',
    (t) => {
      let s = createHysteresisState()
      s = updateHysteresis(s, 1, 0, {
        thetaEnter: 0.5,
        thetaExit: 0.1,
        dwellMs: 120,
      }).state
      const r = updateHysteresis(s, 1, t, {
        thetaEnter: 0.5,
        thetaExit: 0.1,
        dwellMs: 120,
      })
      expect(r.output.active).toBe(t >= 120)
    },
  )
})
