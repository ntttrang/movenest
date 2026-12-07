import { describe, expect, it } from 'vitest'
import { buildBodyFrame, toJoints } from '../../../engine/body'
import type { StepCtx } from '../../../engine/activity'
import { mulberry32 } from '../../../engine/rng'
import { SEGMENT_TAU_DEG, matchSegments } from '../../../motion/segmentMatch'
import { faceOtherWay, realizePose, swapSides, YOGA_LIBRARY } from '../poses'
import { yogaDefinition } from '../session'

function bodyOf(pose: ReturnType<typeof realizePose>) {
  const joints = toJoints(pose)
  return buildBodyFrame(0, joints, joints, null, 16 / 9)
}

describe('segment match', () => {
  it('matches a realized pose and its mirrors', () => {
    const tree = YOGA_LIBRARY.tree
    const pose = realizePose(tree)
    expect(matchSegments(pose, tree.segments, SEGMENT_TAU_DEG.advanced).matched).toBe(true)
    expect(matchSegments(swapSides(pose), tree.segments, SEGMENT_TAU_DEG.advanced).matched).toBe(true)
    expect(matchSegments(faceOtherWay(pose), tree.segments, SEGMENT_TAU_DEG.advanced).matched).toBe(true)
    expect(matchSegments(swapSides(pose), tree.segments, SEGMENT_TAU_DEG.beginner).swapped).toBe(true)
  })

  it('lets beginner accept a 22° miss that advanced rejects', () => {
    const pose = realizePose(YOGA_LIBRARY.mountain)
    const elbow = pose[13]!
    const rad = (22 * Math.PI) / 180
    pose[15] = {
      x: elbow.x + Math.sin(rad) * 0.16,
      y: elbow.y + Math.cos(rad) * 0.16,
      visibility: 1,
    }
    const targets = YOGA_LIBRARY.mountain.segments
    expect(matchSegments(pose, targets, SEGMENT_TAU_DEG.beginner).matched).toBe(true)
    expect(matchSegments(pose, targets, SEGMENT_TAU_DEG.advanced).matched).toBe(false)
  })

  it('does not accumulate hold while the body is moving', () => {
    const def = yogaDefinition('pose:mountain')
    const rng = mulberry32(1)
    const ctx: StepCtx = { rng, emit: () => {} }
    let state = def.init({
      seed: 1,
      slots: [{ slot: 0, playerId: 'p', name: 'Kip', color: '#3dd6c6', kind: 'human' }],
      difficulty: 'beginner',
      config: {},
      nowMs: 0,
    })
    const still = realizePose(YOGA_LIBRARY.mountain)
    const frame = (t: number, pose: typeof still) => ({
      tMs: t,
      dtMs: 16,
      aspect: 16 / 9,
      bodies: [bodyOf(pose)],
    })
    state = def.step(state, frame(0, still), ctx)
    state = def.step(state, frame(300, still), ctx)
    const afterStill = state.holdMs
    expect(afterStill).toBeGreaterThan(200)
    const shifted = still.map((p) => ({ ...p, x: p.x + 0.25 }))
    state = def.step(state, frame(560, shifted), ctx)
    state = def.step(state, frame(820, shifted.map((p) => ({ ...p, x: p.x + 0.25 }))), ctx)
    expect(state.holdMs).toBe(afterStill)
  })

  it('saves a single pose as a hold score and a flow as a flow score', () => {
    const pose = yogaDefinition('pose:tree')
    const flow = yogaDefinition('flow:sunrise-stretch')
    expect(pose.key).toBe('pose:tree')
    expect(flow.key).toBe('flow:sunrise-stretch')
    const ctx: StepCtx = { rng: mulberry32(2), emit: () => {} }
    const init = {
      seed: 1,
      slots: [{ slot: 0 as const, playerId: 'p', name: 'Kip', color: '#3dd6c6', kind: 'human' as const }],
      difficulty: 'beginner' as const,
      config: {},
      nowMs: 0,
    }
    const poseScore = pose.result(pose.init(init), 0)?.score
    const flowScore = flow.result(flow.init(init), 0)?.score
    expect(poseScore?.kind).toBe('hold')
    expect(flowScore?.kind).toBe('flow')
    if (flowScore?.kind === 'flow') expect(flowScore.posesTotal).toBe(5)
    expect(ctx.rng).toBeTypeOf('function')
    expect(yogaDefinition('flow:warrior-path').durationMs).toBe(10 * 60_000)
    expect(yogaDefinition('flow:desk-unwind').framing).toBe('upper-body')
  })

  it('matches every pose, including a mirror and a cropped desk seat', () => {
    const poses = Object.values(YOGA_LIBRARY)
    expect(poses).toHaveLength(28)
    expect(YOGA_LIBRARY['childs-pose']?.title).toBe("Child's Pose")
    for (const def of poses) {
      const pose = realizePose(def)
      expect(matchSegments(pose, def.segments, SEGMENT_TAU_DEG.beginner).matched, def.id).toBe(true)
      expect(matchSegments(swapSides(pose), def.segments, SEGMENT_TAU_DEG.beginner).matched, def.id).toBe(true)
      expect(matchSegments(faceOtherWay(pose), def.segments, SEGMENT_TAU_DEG.beginner).matched, def.id).toBe(true)
    }
    const desk = realizePose(YOGA_LIBRARY['easy-seat'])
    desk[23]!.visibility = 0
    desk[24]!.visibility = 0
    expect(matchSegments(desk, YOGA_LIBRARY['easy-seat'].segments, SEGMENT_TAU_DEG.beginner).matched).toBe(true)
  })
})