import type { ActivityKey } from '@movenest/shared'
import type { ActivityDefinition, InitCtx, StepCtx } from '../../engine/activity'
import { toIso } from '../../render/renderer'
import type { FrameInput, Slot } from '../../engine/types'
import { handsSpan } from '../../motion/handsSpan'
import { crossesBasket, rememberBasket, type BasketMemory } from '../party/kit/basket'
import { buildSchedule, laneX, type ScheduledDrop } from '../party/kit/schedule'
import { pointsScore } from '../party/kit/scoring'

const KEY = 'game:dumpling-catch' as ActivityKey
const Y0 = -0.18
const VY = 0.48

export interface DumplingCfg {
  durationMs?: number
  count?: number
  badRatio?: number
}

interface Item {
  id: number
  slot: Slot
  kind: ScheduledDrop['kind']
  localX: number
  x: number
  y: number
  prevY: number | null
  resolved: boolean
}

interface State {
  startedAt: number
  durationMs: number
  schedule: ScheduledDrop[]
  items: Item[]
  spawned: Record<string, boolean>
  points: [number, number]
  hits: [number, number]
  misses: [number, number]
  baskets: [BasketMemory | null, BasketMemory | null]
  names: [string, string]
  colors: [string, string]
  nowMs: number
  slots: Slot[]
}

function spawnKey(slot: number, id: number): string {
  return `${slot}:${id}`
}

function poseOf(frame: FrameInput, slot: Slot) {
  const body = frame.bodies[slot]
  if (!body) return null
  return body.joints.map((j) => ({ x: j.x, y: j.y, visibility: j.v }))
}

export const dumplingCatch: ActivityDefinition<State, DumplingCfg> = {
  key: KEY,
  framing: 'hips-up',
  players: { min: 1, max: 2 },
  durationMs: 30_000,
  rules: {
    title: 'Dumpling Catch',
    rule: 'Hold a steamer basket between your hands. Catch dumplings, dodge chilies.',
    demo: 'catch',
  },
  init(ctx: InitCtx<DumplingCfg>): State {
    const durationMs = ctx.config?.durationMs ?? 30_000
    const count = ctx.config?.count ?? 8
    return {
      startedAt: ctx.nowMs,
      durationMs,
      schedule: buildSchedule(ctx.seed, {
        durationMs,
        count,
        badRatio: ctx.config?.badRatio ?? 0.25,
      }),
      items: [],
      spawned: {},
      points: [0, 0],
      hits: [0, 0],
      misses: [0, 0],
      baskets: [null, null],
      names: [ctx.slots[0]?.name ?? 'Kip', ctx.slots[1]?.name ?? 'Pia'],
      colors: [ctx.slots[0]?.color ?? '#3dd6c6', ctx.slots[1]?.color ?? '#ff8c5a'],
      nowMs: ctx.nowMs,
      slots: ctx.slots.map((s) => s.slot),
    }
  },
  step(state: State, frame: FrameInput, ctx: StepCtx): State {
    const t = frame.tMs - state.startedAt
    const items = state.items.map((item) => ({ ...item }))
    const spawned = { ...state.spawned }
    const points: [number, number] = [...state.points]
    const hits: [number, number] = [...state.hits]
    const misses: [number, number] = [...state.misses]
    const baskets: [BasketMemory | null, BasketMemory | null] = [...state.baskets]

    const slots: Slot[] = state.slots.length ? state.slots : [0]

    for (const slot of slots) {
      const pose = poseOf(frame, slot)
      const body = frame.bodies[slot]
      const span = pose && body ? handsSpan(pose, body.L) : null
      baskets[slot] = rememberBasket(
        baskets[slot],
        span
          ? { centerX: span.center.x, topY: span.topY, width: span.width, valid: span.valid }
          : null,
        frame.tMs,
      )
    }

    for (const drop of state.schedule) {
      if (t < drop.tMs) continue
      for (const slot of slots) {
        const key = spawnKey(slot, drop.id)
        if (spawned[key]) continue
        spawned[key] = true
        const age = (t - drop.tMs) / 1000
        items.push({
          id: drop.id,
          slot,
          kind: drop.kind,
          localX: drop.localX,
          x: laneX(slot, drop.localX),
          y: Y0 + VY * age,
          prevY: null,
          resolved: false,
        })
      }
    }

    for (const item of items) {
      if (item.resolved) continue
      const dropT = state.schedule.find((d) => d.id === item.id)?.tMs ?? 0
      const age = Math.max(0, (t - dropT) / 1000)
      item.prevY = item.y
      item.y = Y0 + VY * age
      const basket = baskets[item.slot]
      if (crossesBasket(item.prevY, item.y, item.x, basket)) {
        item.resolved = true
        if (item.kind === 'good') {
          points[item.slot] += 10
          hits[item.slot] += 1
          ctx.emit({ type: 'point', slot: item.slot, delta: 10, at: { x: item.x, y: item.y } })
          ctx.emit({ type: 'sfx', sound: 'pop' })
        } else {
          points[item.slot] = Math.max(0, points[item.slot] - 5)
          misses[item.slot] += 1
          ctx.emit({ type: 'point', slot: item.slot, delta: -5 })
          ctx.emit({ type: 'sfx', sound: 'hit' })
        }
      } else if (item.y > 1.12) {
        item.resolved = true
        if (item.kind === 'good') misses[item.slot] += 1
      }
    }

    return { ...state, items, spawned, points, hits, misses, baskets, nowMs: frame.tMs }
  },
  draw(state, frame, r) {
    const aspect = frame.aspect
    r.sprite('bao', toIso({ x: 0.5, y: 0.08 }, aspect), { scale: 1.4 })
    for (const item of state.items) {
      if (item.resolved) continue
      r.sprite(item.kind === 'good' ? 'dumpling' : 'chili', toIso({ x: item.x, y: item.y }, aspect), {
        scale: 0.9,
      })
    }
    for (const slot of [0, 1] as const) {
      const basket = state.baskets[slot]
      if (!basket) continue
      r.sprite('basket', toIso({ x: basket.centerX, y: basket.topY }, aspect), { scale: 1.1 })
    }
    r.text('Catch dumplings · dodge chilies', toIso({ x: 0.5, y: 0.94 }, aspect), {
      size: 18,
      color: '#d5dcf2',
    })
  },
  hud(state) {
    return state.slots.map((slot) => ({
      label: state.names[slot] ?? (slot === 0 ? 'Kip' : 'Pia'),
      primary: `${state.points[slot]} pts`,
      cue: state.hits[slot] ? 'Nice catch' : 'Hands together',
      detail: `${state.hits[slot]} caught · ${state.misses[slot]} missed`,
      color: state.colors[slot] ?? '#3dd6c6',
    }))
  },
  phase(state) {
    return state.nowMs - state.startedAt >= state.durationMs ? 'complete' : 'playing'
  },
  result(state, slot) {
    return { score: pointsScore(state.points[slot] ?? 0, state.hits[slot] ?? 0, state.misses[slot] ?? 0) }
  },
}

export function dumplingSchedule(state: State): readonly ScheduledDrop[] {
  return state.schedule
}

export function dumplingItems(state: State): readonly Item[] {
  return state.items
}
