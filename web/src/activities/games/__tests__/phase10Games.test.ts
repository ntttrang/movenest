import { squatBottomPose, standingPose, type LandmarkPoint } from '@movenest/shared'
import { describe, expect, it } from 'vitest'
import type { StepCtx } from '../../../engine/activity'
import { buildBodyFrame, toJoints } from '../../../engine/body'
import { mulberry32 } from '../../../engine/rng'
import type { FrameInput, Slot } from '../../../engine/types'
import { leftHandPoint, rightHandPoint } from '../../../motion/colliders'
import { chefsOrder, chefsTarget } from '../chefsOrder'
import { dragonPaddle } from '../dragonPaddle'
import { lanternKeeper } from '../lanternKeeper'
import { pancakeStack } from '../pancakeStack'
import { rainFlowers, rainMaker } from '../rainMaker'
import { ufoPilot, ufoWeave } from '../ufoWeave'

const KIP = { slot: 0 as Slot, playerId: 'p1', name: 'Kip', color: '#3dd6c6', kind: 'human' as const }
const PIA = { slot: 1 as Slot, playerId: 'p2', name: 'Pia', color: '#ff8c5a', kind: 'human' as const }

function frame(tMs: number, poses: Array<LandmarkPoint[] | null>, dtMs = 50): FrameInput {
  const aspect = 16 / 9
  return {
    tMs,
    dtMs,
    aspect,
    bodies: poses.map((pose, i) => {
      if (!pose) return null
      const joints = toJoints(pose)
      return buildBodyFrame((i === 0 ? 0 : 1) as Slot, joints, joints, null, aspect)
    }),
  }
}

function step<S>(
  def: {
    init(ctx: {
      seed: number
      slots: typeof KIP[]
      difficulty: 'beginner'
      config: { durationMs?: number }
      nowMs: number
    }): S
    step(state: S, frame: FrameInput, ctx: StepCtx): S
  },
  slots: typeof KIP[],
  samples: Array<{ t: number; poses: Array<LandmarkPoint[] | null> }>,
): S {
  let state = def.init({ seed: 1, slots, difficulty: 'beginner', config: {}, nowMs: 0 })
  const rng = mulberry32(1)
  for (const sample of samples) {
    state = def.step(state, frame(sample.t, sample.poses), {
      rng,
      emit: () => undefined,
    })
  }
  return state
}

function poseAt(x: number): LandmarkPoint[] {
  return standingPose({ centerX: x })
}

describe('rain maker', () => {
  it('waters a flower when a squat finishes under the cloud', () => {
    const standing = poseAt(0.5)
    const squat = squatBottomPose({ centerX: 0.5 })
    const state = step(rainMaker, [KIP], [
      { t: 0, poses: [standing] },
      { t: 200, poses: [squat] },
      { t: 400, poses: [squat] },
      { t: 700, poses: [squat] },
      { t: 1100, poses: [standing] },
    ])
    expect(rainFlowers(state)).toBeGreaterThan(0)
    expect(state.points[0]).toBeGreaterThan(0)
  })

  it('counts a shoulder squat when the hips are hidden', () => {
    const hidden = poseAt(0.5)
    hidden[23] = { ...hidden[23]!, visibility: 0 }
    hidden[24] = { ...hidden[24]!, visibility: 0 }
    const dropped = hidden.map((lm) => ({ ...lm }))
    dropped[11] = { ...dropped[11]!, y: dropped[11]!.y + 0.16 }
    dropped[12] = { ...dropped[12]!, y: dropped[12]!.y + 0.16 }
    const back = hidden.map((lm) => ({ ...lm }))
    const state = step(rainMaker, [KIP], [
      { t: 0, poses: [hidden] },
      { t: 400, poses: [hidden] },
      { t: 700, poses: [dropped] },
      { t: 1000, poses: [dropped] },
      { t: 1400, poses: [back] },
    ])
    expect(state.usingShoulders).toBe(true)
    expect(state.points[0]).toBeGreaterThan(0)
  })
})

describe('pancake stack', () => {
  it('stacks a pancake on the duck', () => {
    const standing = poseAt(0.5)
    const ducked = poseAt(0.5)
    ducked[0] = { ...ducked[0]!, y: ducked[0]!.y + 0.2 }
    const state = step(pancakeStack, [KIP], [
      { t: 0, poses: [standing] },
      { t: 80, poses: [ducked] },
      { t: 160, poses: [ducked] },
    ])
    expect(state.stack).toBeGreaterThan(0)
    expect(state.points[0]).toBeGreaterThan(0)
  })
})

describe('dragon paddle', () => {
  it('scores a full arm cycle', () => {
    const arms = (mode: 'up' | 'down') => {
      const pose = poseAt(0.5)
      const dy = mode === 'up' ? -0.2 : 0.2
      pose[15] = { ...pose[15]!, y: pose[11]!.y + dy }
      pose[16] = { ...pose[16]!, y: pose[12]!.y + dy }
      return pose
    }
    const state = step(dragonPaddle, [KIP], [
      { t: 0, poses: [arms('up')] },
      { t: 200, poses: [arms('down')] },
      { t: 400, poses: [arms('up')] },
    ])
    expect(state.points[0]).toBeGreaterThan(0)
    expect(state.boat[0]).toBeGreaterThan(0.2)
  })
})

describe('lantern keeper', () => {
  it('keeps a moth that is already in the open hands', () => {
    const pose = poseAt(0.5)
    pose[15] = { x: 0.35, y: 0.55, visibility: 1 }
    pose[16] = { x: 0.65, y: 0.55, visibility: 1 }
    const state = step(lanternKeeper, [KIP], [{ t: 50, poses: [pose] }])
    expect(state.kept).toBeGreaterThan(0)
    expect(state.points[0]).toBeGreaterThan(0)
  })
})

describe("chef's order", () => {
  it('spawns one shared ingredient and awards the player who reaches it', () => {
    const kip = poseAt(0.28)
    const pia = poseAt(0.72)
    let state = step(chefsOrder, [KIP, PIA], [{ t: 0, poses: [kip, pia] }])
    const target = chefsTarget(state)
    expect(target).not.toBeNull()
    const nearest = (pose: LandmarkPoint[]) => {
      const hands = [leftHandPoint(pose), rightHandPoint(pose)].filter((h) => h !== null)
      return Math.min(...hands.map((h) => Math.hypot(h!.x - target!.x, h!.y - target!.y)))
    }
    expect(nearest(kip)).toBeCloseTo(nearest(pia), 2)
    expect(state.points[0]).toBe(0)
    expect(state.points[1]).toBe(0)
    const reach = poseAt(0.28)
    reach[15] = { x: target!.x, y: target!.y, visibility: 1 }
    reach[19] = { x: target!.x, y: target!.y, visibility: 1 }
    reach[16] = { x: target!.x, y: target!.y, visibility: 1 }
    reach[20] = { x: target!.x, y: target!.y, visibility: 1 }
    state = chefsOrder.step(state, frame(80, [reach, pia]), { rng: mulberry32(2), emit: () => undefined })
    expect(state.points[0]).toBe(1)
    expect(state.points[1]).toBe(0)
    expect(chefsTarget(state)?.claimed).toBe(true)
  })
})

describe('ufo weave', () => {
  it('clears a rock in the other lane', () => {
    const pose = poseAt(0.72)
    const samples = []
    for (let t = 0; t <= 2200; t += 50) samples.push({ t, poses: [pose] })
    const state = step(ufoWeave, [KIP], samples)
    expect(state.points[0]).toBeGreaterThan(0)
    expect(state.misses[0]).toBe(0)
  })

  it('misses a rock it does not duck', () => {
    const pose = poseAt(0.22)
    const samples = []
    for (let t = 0; t <= 2200; t += 50) samples.push({ t, poses: [pose] })
    const state = step(ufoWeave, [KIP], samples)
    expect(state.misses[0]).toBeGreaterThan(0)
  })

  it('ducks under a rock', () => {
    const standing = poseAt(0.22)
    const ducked = poseAt(0.22)
    ducked[0] = { ...ducked[0]!, y: ducked[0]!.y + 0.2 }
    const samples = [{ t: 0, poses: [standing] }]
    for (let t = 50; t <= 2200; t += 50) samples.push({ t, poses: [ducked] })
    const state = step(ufoWeave, [KIP], samples)
    expect(state.misses[0]).toBe(0)
    expect(state.points[0]).toBeGreaterThan(0)
    expect(ufoPilot(state, 0)?.rocks.some((rock) => rock.resolved)).toBe(true)
  })
})
