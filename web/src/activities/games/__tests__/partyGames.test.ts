import { standingPose, type LandmarkPoint } from '@movenest/shared'
import { describe, expect, it } from 'vitest'
import type { StepCtx } from '../../../engine/activity'
import { buildBodyFrame, toJoints } from '../../../engine/body'
import { mulberry32 } from '../../../engine/rng'
import type { FrameInput, Slot } from '../../../engine/types'
import { rememberBasket } from '../../party/kit/basket'
import { buildSchedule, laneX } from '../../party/kit/schedule'
import { starsForScores } from '../../party/kit/scoring'
import { dumplingCatch, dumplingItems, dumplingSchedule } from '../dumplingCatch'
import { jellyBonk, jellyItems } from '../jellyBonk'
import { statueStop, statueView, tockBeats } from '../statueStop'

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

function handsAt(x: number): LandmarkPoint[] {
  const pose = standingPose({ centerX: x })
  const y = 0.62
  pose[15] = { x: x - 0.07, y, visibility: 1 }
  pose[16] = { x: x + 0.07, y, visibility: 1 }
  return pose
}

function drive<S>(
  def: {
    init(ctx: {
      seed: number
      slots: typeof KIP[]
      difficulty: 'beginner'
      config: any
      nowMs: number
    }): S
    step(state: S, frame: FrameInput, ctx: StepCtx): S
  },
  seed: number,
  slots: typeof KIP[],
  config: any,
  poseAt: (t: number, state: S) => Array<LandmarkPoint[] | null>,
  end = 36_000,
): { state: S; events: { type: string; cue?: string }[] } {
  let state = def.init({ seed, slots, difficulty: 'beginner', config, nowMs: 0 })
  const events: { type: string; cue?: string }[] = []
  const rng = mulberry32(seed)
  for (let t = 0; t <= end; t += 50) {
    state = def.step(state, frame(t, poseAt(t, state)), {
      rng,
      emit: (e) => events.push(e as { type: string; cue?: string }),
    })
  }
  return { state, events }
}

describe('dumpling catch', () => {
  it('gives both players the same spawn schedule for a seed', () => {
    const a = buildSchedule(11, { durationMs: 30_000, count: 8, badRatio: 0.25 })
    const b = buildSchedule(11, { durationMs: 30_000, count: 8, badRatio: 0.25 })
    expect(b).toEqual(a)
    const state = dumplingCatch.init({
      seed: 11,
      slots: [KIP, PIA],
      difficulty: 'beginner',
      config: { badRatio: 0.25, count: 8 },
      nowMs: 0,
    })
    const stepped = dumplingCatch.step(state, frame(20_000, [handsAt(0.3), handsAt(0.7)]), {
      rng: mulberry32(1),
      emit: () => {},
    })
    const items = dumplingItems(stepped)
    const ids = [...new Set(items.map((item) => item.id))]
    for (const id of ids) {
      const pair = items.filter((item) => item.id === id)
      expect(pair.map((item) => item.localX)).toEqual([pair[0]!.localX, pair[0]!.localX])
      expect(pair.map((item) => item.kind)).toEqual([pair[0]!.kind, pair[0]!.kind])
      expect(pair[1]!.x).toBeCloseTo(1 - pair[0]!.x, 5)
    }
  })

  it('catches every dumpling when the basket sits under each drop', () => {
    const { state } = drive(
      dumplingCatch,
      4,
      [KIP],
      { badRatio: 0, count: 6, durationMs: 30_000 },
      (_t, current) => {
        const schedule = dumplingSchedule(current as ReturnType<typeof dumplingCatch.init>)
        const t = _t
        const active = schedule.find((drop) => t >= drop.tMs && t < drop.tMs + 4000)
        const x = active ? laneX(0, active.localX) : 0.25
        return [handsAt(x)]
      },
    )
    const result = dumplingCatch.result(state, 0)
    const schedule = dumplingSchedule(state)
    expect(schedule.filter((d) => d.kind === 'good' || d.kind === 'gold')).toHaveLength(6)
    expect(result?.score).toMatchObject({ kind: 'points', hits: 6, misses: 0 })
  })

  it('awards +30 for a golden dumpling', () => {
    const { state, events } = drive(
      dumplingCatch,
      99,
      [KIP],
      { badRatio: 0, count: 4, goldRatio: 1, durationMs: 30_000 },
      (_t, current) => {
        const schedule = dumplingSchedule(current as ReturnType<typeof dumplingCatch.init>)
        const active = schedule.find((drop) => _t >= drop.tMs && _t < drop.tMs + 4000)
        const x = active ? laneX(0, active.localX) : 0.25
        return [handsAt(x)]
      },
    )
    expect(dumplingSchedule(state).every((d) => d.kind === 'gold')).toBe(true)
    expect(dumplingCatch.result(state, 0)?.score).toMatchObject({
      kind: 'points',
      points: 120,
      hits: 4,
    })
    expect(events.some((e) => e.type === 'point')).toBe(true)
  })

  it.each([1, 2, 3, 9, 42])('schedule seed %s is stable and mirrored', (seed) => {
    const drops = buildSchedule(seed, { durationMs: 30_000, count: 5, badRatio: 0 })
    expect(buildSchedule(seed, { durationMs: 30_000, count: 5, badRatio: 0 })).toEqual(drops)
    for (const drop of drops) {
      expect(laneX(1, drop.localX)).toBeCloseTo(1 - laneX(0, drop.localX), 5)
    }
  })
})

describe('basket memory', () => {
  it('holds the last basket for 300ms when wrists vanish', () => {
    const held = rememberBasket(null, { centerX: 0.4, topY: 0.6, width: 0.2, valid: true }, 1000)
    expect(rememberBasket(held, { centerX: 0, topY: 0, width: 0, valid: false }, 1200)?.centerX).toBe(0.4)
    expect(rememberBasket(held, { centerX: 0, topY: 0, width: 0, valid: false }, 1400)).toBeNull()
  })
})

describe('jelly bonk', () => {
  it('pops every jellyfish the helmet touches', () => {
    const { state } = drive(
      jellyBonk,
      8,
      [KIP],
      { count: 5, durationMs: 30_000 },
      (t, current) => {
        const schedule = (current as { schedule: { tMs: number; localX: number }[] }).schedule
        const active = schedule.find((drop) => t >= drop.tMs && t < drop.tMs + 2500)
        const x = active ? laneX(0, active.localX) : 0.3
        return [standingPose({ centerX: x })]
      },
    )
    const pops = jellyItems(state).filter((j) => !j.alive && j.y < 1.1)
    expect(jellyBonk.result(state, 0)?.score).toMatchObject({ kind: 'points', hits: pops.length })
    expect(jellyBonk.result(state, 0)?.score).toMatchObject({ hits: 5, misses: 0 })
  })
})

describe('statue stop', () => {
  it('keeps music and Tock’s turn in the same step and says Freeze', () => {
    const beats = tockBeats(3, 30_000)
    const look = beats.find((b) => b.looking)!
    let state = statueStop.init({
      seed: 3,
      slots: [KIP],
      difficulty: 'beginner',
      config: {},
      nowMs: 0,
    })
    const events: { type: string; cue?: string }[] = []
    const stepAt = (t: number, pose: LandmarkPoint[]) => {
      state = statueStop.step(state, frame(t, [pose]), {
        rng: mulberry32(1),
        emit: (e) => events.push(e as { type: string; cue?: string }),
      })
      expect(statueView(state).musicOn).toBe(!statueView(state).looking)
    }
    stepAt(0, standingPose())
    expect(statueView(state).looking).toBe(false)
    stepAt(look.tMs, standingPose())
    expect(statueView(state).looking).toBe(true)
    expect(events.some((e) => e.type === 'cue' && e.cue === 'Freeze!')).toBe(true)
  })

  it('ignores motion during the 400ms grace and catches motion after it', () => {
    const beats = tockBeats(5, 30_000)
    const look = beats.find((b) => b.looking)!
    let state = statueStop.init({
      seed: 5,
      slots: [KIP],
      difficulty: 'beginner',
      config: {},
      nowMs: 0,
    })
    const stepAt = (t: number, pose: LandmarkPoint[]) => {
      state = statueStop.step(state, frame(t, [pose]), { rng: mulberry32(1), emit: () => {} })
    }
    stepAt(0, standingPose())
    for (let t = look.tMs; t < look.tMs + 350; t += 50) {
      const pose = standingPose()
      pose[15] = { x: 0.1 + (t % 2) * 0.5, y: 0.2, visibility: 1 }
      pose[16] = { x: 0.9, y: 0.8, visibility: 1 }
      stepAt(t, pose)
    }
    expect(statueView(state).caught[0]).toBe(0)
    for (let t = look.tMs + 450; t < look.tMs + 900; t += 50) {
      const pose = standingPose()
      const swing = t % 100 < 50 ? 0.05 : 0.7
      pose[0] = { x: swing, y: 0.2, visibility: 1 }
      pose[15] = { x: swing, y: 0.3, visibility: 1 }
      pose[16] = { x: 1 - swing, y: 0.9, visibility: 1 }
      stepAt(t, pose)
    }
    expect(statueView(state).caught[0]).toBeGreaterThanOrEqual(1)
  })

  it('does not catch a player who stays still while Tock looks', () => {
    const { state } = drive(statueStop, 6, [KIP], {}, () => [standingPose()], 12_000)
    expect(statueView(state).caught[0]).toBe(0)
    expect(statueView(state).musicOn).toBe(!statueView(state).looking)
  })
})

describe('stars', () => {
  it('shares a star on a tie and awards the higher score otherwise', () => {
    expect(starsForScores([3, 3])).toEqual([1, 1])
    expect(starsForScores([4, 2])).toEqual([1, 0])
    expect(starsForScores([1, 5])).toEqual([0, 1])
  })
})
