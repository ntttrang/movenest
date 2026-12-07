import type { ActivityKey } from '@movenest/shared'
import type { ActivityDefinition } from '../../engine/activity'
import { createShoulderDropState, updateShoulderDrop, type ShoulderDropState } from '../../motion/shoulderDrop'
import { toIso } from '../../render/renderer'
import { paintChip, blankRound, roundHud, roundOver, type RoundBits } from '../party/kit/round'
import { pointsScore } from '../party/kit/scoring'

const KEY = 'game:rain-maker' as ActivityKey
const XS = [0.5, 0.32, 0.68, 0.4, 0.6]

interface Cloud {
  x: number
  from: number
  until: number
  watered: boolean
}

interface State extends RoundBits {
  nowMs: number
  clouds: Cloud[]
  drop: [ShoulderDropState, ShoulderDropState]
  hip0: [number | null, number | null]
  shoulder0: [number | null, number | null]
  L0: [number, number]
  flowers: number
  usingShoulders: boolean
}

function cloudsFor(durationMs: number): Cloud[] {
  const out: Cloud[] = []
  const n = Math.max(6, Math.ceil(durationMs / 2500))
  for (let i = 0; i < n; i++) {
    out.push({
      x: XS[i % XS.length]!,
      from: i * 2500,
      until: i * 2500 + 2200,
      watered: false,
    })
  }
  return out
}

export const rainMaker: ActivityDefinition<State, { durationMs?: number } | undefined> = {
  key: KEY,
  framing: 'hips-up',
  players: { min: 1, max: 2 },
  rules: {
    title: 'Rain Maker',
    rule: 'Squat under a cloud to water the flower. Shoulders count when hips are hidden.',
    demo: 'rain',
  },
  durationMs: 30_000,
  init(ctx) {
    const durationMs = ctx.config?.durationMs ?? 30_000
    const drop = createShoulderDropState()
    return {
      ...blankRound(ctx.slots, ctx.nowMs, durationMs),
      nowMs: ctx.nowMs,
      clouds: cloudsFor(durationMs),
      drop: [drop, createShoulderDropState()],
      hip0: [null, null],
      shoulder0: [null, null],
      L0: [0.25, 0.25],
      flowers: 0,
      usingShoulders: false,
    }
  },
  step(state, frame, ctx) {
    const next: State = {
      ...state,
      nowMs: frame.tMs,
      clouds: state.clouds.map((c) => ({ ...c })),
      drop: [state.drop[0], state.drop[1]],
      hip0: [...state.hip0] as [number | null, number | null],
      shoulder0: [...state.shoulder0] as [number | null, number | null],
      L0: [...state.L0] as [number, number],
      points: [...state.points] as [number, number],
      hits: [...state.hits] as [number, number],
    }
    let flowers = state.flowers
    let usingShoulders = false
    for (const slot of state.slots) {
      const body = frame.bodies[slot]
      if (!body) continue
      if (next.hip0[slot] === null && body.hipCenter) next.hip0[slot] = body.hipCenter.y
      if (next.shoulder0[slot] === null) next.shoulder0[slot] = body.shoulderCenter.y
      if (body.L > 0.05) next.L0[slot] = body.L
      const updated = updateShoulderDrop(
        next.drop[slot],
        {
          hipY: body.hipCenter?.y ?? null,
          hipY0: next.hip0[slot],
          shoulderY: body.shoulderCenter.y,
          shoulderY0: next.shoulder0[slot],
          L0: next.L0[slot],
          hipsUsable: body.regions.hips && body.hipCenter !== null,
        },
        frame.tMs,
        { beginner: true },
      )
      next.drop[slot] = updated.state
      if (updated.output.source === 'shoulder') usingShoulders = true
      if (!updated.output.repCompleted) continue
      const x =
        updated.output.source === 'shoulder'
          ? body.shoulderCenter.x
          : (body.hipCenter?.x ?? body.shoulderCenter.x)
      const cloud = next.clouds.find(
        (c) => !c.watered && frame.tMs >= c.from && frame.tMs <= c.until && Math.abs(c.x - x) <= 0.18,
      )
      if (!cloud) continue
      cloud.watered = true
      flowers += 1
      next.points[slot] = (next.points[slot] ?? 0) + 1
      next.hits[slot] = (next.hits[slot] ?? 0) + 1
      ctx.emit({ type: 'point', slot, delta: 1 })
    }
    return { ...next, flowers, usingShoulders }
  },
  draw(state, frame, r) {
    const aspect = frame.aspect
    for (const cloud of state.clouds) {
      if (frame.tMs < cloud.from || frame.tMs > cloud.until) continue
      r.ring(toIso({ x: cloud.x, y: 0.22 }, aspect), 0.06, cloud.watered ? 1 : 0.4, {
        color: cloud.watered ? '#7dcea0' : '#d6e4ff',
      })
    }
    r.text(`${state.flowers} flowers watered`, toIso({ x: 0.5, y: 0.78 }, aspect), {
      size: 18,
      color: '#d5dcf2',
    })
    paintChip(
      'rain-flowers',
      state.usingShoulders ? 'Counting from shoulders' : `${state.flowers} flowers`,
    )
  },
  hud(state) {
    return roundHud(state, 'Squat under a cloud')
  },
  phase(state) {
    return roundOver(state, state.nowMs) ? 'complete' : 'playing'
  },
  result(state, slot) {
    return { score: pointsScore(state.points[slot] ?? 0, state.hits[slot] ?? 0, state.misses[slot] ?? 0) }
  },
}

export function rainClouds(state: State): readonly Cloud[] {
  return state.clouds
}

export function rainFlowers(state: State): number {
  return state.flowers
}
