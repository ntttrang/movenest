import { describe, expect, it } from 'vitest'
import * as fc from 'fast-check'
import {
  standingPose,
  squatBottomPose,
  duckPose,
  jumpPose,
  armsUpPose,
  withVisibility,
  midHipY,
  midShoulderY,
} from '@movenest/shared'
import {
  createSquatCounterState,
  updateSquatCounter,
  type SquatCounterConfig,
} from '../../logic/squatCounter'
import { createHipDropState, hipDropSignal, updateHipDrop } from '../hipDrop'
import { createShoulderDropState, updateShoulderDrop } from '../shoulderDrop'
import { detectDuckJump } from '../duckJump'
import { classifyJack, createJacksState, updateJacks } from '../jacks'
import * as motion from '../index'

const squatCfg: SquatCounterConfig = {
  downThresholdDeg: 100,
  upThresholdDeg: 155,
  smoothingAlpha: 1,
  minVisibility: 0.5,
  downDepthTorsos: 0.35,
  upDepthTorsos: 0.12,
}

function calibrate(state: ReturnType<typeof createSquatCounterState>, pose: ReturnType<typeof standingPose>, t0 = 0) {
  let s = state
  for (let i = 0; i < 12; i++) {
    s = updateSquatCounter(s, pose, t0 + i * 16, squatCfg)
  }
  return s
}

describe('PR 2.2 integration', () => {
  it('front-view squat via hipDrop counts where depth moves', () => {
    const stand = standingPose()
    let s = calibrate(createSquatCounterState(), stand)
    expect(s.baselineHipY).not.toBeNull()
    expect(s.baselineL0).not.toBeNull()

    const bottom = squatBottomPose()
    s = updateSquatCounter(s, bottom, 500, squatCfg)
    expect(s.phase).toBe('down')
    s = updateSquatCounter(s, stand, 600, squatCfg)
    expect(s.reps).toBe(1)
    expect(s.cue).toBe('good_rep')
  })

  it('cropped feet still counts via shoulderDrop path', () => {
    const stand = standingPose()
    let s = calibrate(createSquatCounterState(), stand)
    // Crop ankles+hips after calibration → shoulder fallback after 300ms
    const croppedStand = withVisibility(stand, { hips: 0.1, ankles: 0.1, knees: 0.1 })
    s = updateSquatCounter(s, croppedStand, 1000, squatCfg)
    s = updateSquatCounter(s, croppedStand, 1300, squatCfg)
    expect(s.usingShoulders).toBe(true)

    const dropped = withVisibility(stand, { hips: 0.1, ankles: 0.1, knees: 0.1 })
    // Drop shoulders ~0.35 L0
    const L0 = s.baselineL0!
    const sy0 = s.baselineShoulderY!
    dropped[11] = { ...dropped[11]!, y: sy0 + 0.35 * L0 }
    dropped[12] = { ...dropped[12]!, y: sy0 + 0.35 * L0 }
    s = updateSquatCounter(s, dropped, 1400, squatCfg)
    expect(s.phase).toBe('down')
    // Rise
    const up = withVisibility(stand, { hips: 0.1, ankles: 0.1, knees: 0.1 })
    s = updateSquatCounter(s, up, 1500, squatCfg)
    expect(s.reps).toBeGreaterThanOrEqual(1)
  })

  it('barrel exports key primitives', () => {
    expect(typeof motion.updateHysteresis).toBe('function')
    expect(typeof motion.updateHipDrop).toBe('function')
    expect(typeof motion.updateShoulderDrop).toBe('function')
    expect(typeof motion.updateStillness).toBe('function')
    expect(typeof motion.updateMotionEnergy).toBe('function')
    expect(typeof motion.updateLateral).toBe('function')
    expect(typeof motion.updateJog).toBe('function')
    expect(typeof motion.detectDuckJump).toBe('function')
    expect(typeof motion.updateArmPump).toBe('function')
    expect(typeof motion.headCollider).toBe('function')
    expect(typeof motion.handsSpan).toBe('function')
    expect(typeof motion.updateJacks).toBe('function')
    expect(typeof motion.checkFraming).toBe('function')
    expect(typeof motion.angleDegrees).toBe('function')
  })

  it.each([
    ['duck', duckPose],
    ['jump', jumpPose],
  ] as const)('detectDuckJump(%s) on fixture', (move, factory) => {
    const stand = standingPose()
    expect(detectDuckJump(factory(), stand[0]!.y, midHipY(stand)!)).toBe(move)
  })

  it('hipDrop golden: three clean front squats', () => {
    const stand = standingPose()
    const hip0 = midHipY(stand)!
    const L0 = 0.25
    let s = createHipDropState()
    for (let rep = 0; rep < 3; rep++) {
      const t0 = rep * 500
      s = updateHipDrop(s, hipDropSignal(hip0 + 0.4 * L0, hip0, L0), t0, { dwellMs: 0 }).state
      s = updateHipDrop(s, hipDropSignal(hip0, hip0, L0), t0 + 100, { dwellMs: 0 }).state
    }
    expect(s.reps).toBe(3)
  })

  it('shoulderDrop golden: desk laptop crop', () => {
    let s = createShoulderDropState()
    const sample = {
      hipY: null as number | null,
      hipY0: 0.55,
      shoulderY: 0.3,
      shoulderY0: 0.3,
      L0: 0.25,
      hipsUsable: false,
    }
    s = updateShoulderDrop(s, sample, 0).state
    s = updateShoulderDrop(s, sample, 300).state
    s = updateShoulderDrop(
      s,
      { ...sample, shoulderY: 0.3 + 0.35 * 0.25 },
      310,
      { dwellMs: 0 },
    ).state
    const r = updateShoulderDrop(s, { ...sample, shoulderY: 0.3 }, 320, { dwellMs: 0 })
    expect(r.output.reps).toBe(1)
    expect(r.output.source).toBe('shoulder')
  })

  it('jacks golden: two reps', () => {
    let s = createJacksState()
    for (let i = 0; i < 2; i++) {
      s = updateJacks(s, standingPose(), 0.16).state
      s = updateJacks(s, armsUpPose(), 0.16).state
      s = updateJacks(s, standingPose(), 0.16).state
    }
    expect(s.reps).toBe(2)
  })

  it('property: hipDrop signal invariant to absolute y shift of baseline+current', () => {
    fc.assert(
      fc.property(
        fc.double({ min: 0, max: 1, noNaN: true }),
        fc.double({ min: -0.2, max: 0.5, noNaN: true }),
        fc.double({ min: 0.1, max: 0.5, noNaN: true }),
        (y0, d, L0) => {
          const a = hipDropSignal(y0 + d, y0, L0)
          const b = hipDropSignal(y0 + 0.3 + d, y0 + 0.3, L0)
          return Math.abs(a - b) < 1e-9
        },
      ),
    )
  })

  it('property: midHip helpers agree with pose', () => {
    fc.assert(
      fc.property(fc.double({ min: 0.4, max: 0.7, noNaN: true }), (hipY) => {
        const p = standingPose({ hipY })
        return Math.abs(midHipY(p)! - hipY) < 1e-9 && midShoulderY(p) !== null
      }),
    )
  })

  it.each([0, 1, 2, 3, 4, 5] as const)('squatCounter invariance run #%s', (n) => {
    const stand = standingPose({ centerX: 0.4 + n * 0.02 })
    let s = calibrate(createSquatCounterState(), stand, n * 1000)
    s = updateSquatCounter(s, squatBottomPose({ centerX: stand[23]!.x + 0.05 }), n * 1000 + 500, squatCfg)
    s = updateSquatCounter(s, stand, n * 1000 + 600, squatCfg)
    expect(s.reps).toBe(1)
  })

  it('classifyJack open requires wrists above nose', () => {
    const pose = armsUpPose()
    pose[15] = { ...pose[15]!, y: pose[0]!.y + 0.05 }
    pose[16] = { ...pose[16]!, y: pose[0]!.y + 0.05 }
    expect(classifyJack(pose, 0.16)).not.toBe('open')
  })
})
