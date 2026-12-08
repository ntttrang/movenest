import type { ActivityKey } from '@movenest/shared'
import type { ActivityDefinition, InitCtx, StepCtx } from '../../engine/activity'
import { toIso } from '../../render/renderer'
import type { FrameInput, Slot } from '../../engine/types'
import { headCollider } from '../../motion/colliders'
import { buildSchedule, laneX, type ScheduledDrop } from '../party/kit/schedule'
import { pointsScore } from '../party/kit/scoring'

const KEY = 'game:jelly-bonk' as ActivityKey
const Y0 = 0.2
const VY = 0.12

export interface JellyCfg {
  durationMs?: number
  count?: number
}

interface Jelly {
  id: number
  slot: Slot
  localX: number
  x: number
  y: number
  alive: boolean
}

interface State {
  startedAt: number
  durationMs: number
  nowMs: number
  schedule: ScheduledDrop[]
  jellies: Jelly[]
  spawned: Record<string, boolean>
  points: [number, number]
  hits: [number, number]
  misses: [number, number]
  names: [string, string]
  colors: [string, string]
  slots: Slot[]
}

function poseOf(frame: FrameInput, slot: Slot) {
  const body = frame.bodies[slot]
  if (!body) return null
  return body.joints.map((j) => ({ x: j.x, y: j.y, visibility: j.v }))
}

export const jellyBonk: ActivityDefinition<State, JellyCfg> = {
  key: KEY,
  framing: 'hips-up',
  players: { min: 1, max: 2 },
  durationMs: 30_000,
  rules: {
    title: 'Jelly Bonk',
    rule: 'A diver helmet rides on your head. Bonk the jellyfish to pop them.',
    demo: 'bonk',
  },
  init(ctx: InitCtx<JellyCfg>): State {
    const durationMs = ctx.config?.durationMs ?? 30_000
    return {
      startedAt: ctx.nowMs,
      durationMs,
      nowMs: ctx.nowMs,
      schedule: buildSchedule(ctx.seed ^ 0x9e3779b9, {
        durationMs,
        count: ctx.config?.count ?? 6,
        badRatio: 0,
      }),
      jellies: [],
      spawned: {},
      points: [0, 0],
      hits: [0, 0],
      misses: [0, 0],
      names: [ctx.slots[0]?.name ?? 'Kip', ctx.slots[1]?.name ?? 'Pia'],
      colors: [ctx.slots[0]?.color ?? '#3dd6c6', ctx.slots[1]?.color ?? '#ff8c5a'],
      slots: ctx.slots.map((s) => s.slot),
    }
  },
  step(state, frame, ctx: StepCtx): State {
    const t = frame.tMs - state.startedAt
    const jellies = state.jellies.map((j) => ({ ...j }))
    const spawned = { ...state.spawned }
    const points: [number, number] = [...state.points]
    const hits: [number, number] = [...state.hits]
    const misses: [number, number] = [...state.misses]
    const slots: Slot[] = state.slots.length ? state.slots : [0]

    for (const drop of state.schedule) {
      if (t < drop.tMs) continue
      for (const slot of slots) {
        const key = `${slot}:${drop.id}`
        if (spawned[key]) continue
        spawned[key] = true
        const age = (t - drop.tMs) / 1000
        jellies.push({
          id: drop.id,
          slot,
          localX: drop.localX,
          x: laneX(slot, drop.localX),
          y: Y0 + VY * age,
          alive: true,
        })
      }
    }

    for (const jelly of jellies) {
      if (!jelly.alive) continue
      const dropT = state.schedule.find((d) => d.id === jelly.id)?.tMs ?? 0
      const age = Math.max(0, (t - dropT) / 1000)
      jelly.y = Y0 + VY * age
      const pose = poseOf(frame, jelly.slot)
      const body = frame.bodies[jelly.slot]
      const head = pose && body ? headCollider(pose, body.L) : null
      if (head) {
        const d = Math.hypot(head.center.x - jelly.x, head.center.y - jelly.y)
        if (d <= head.radius + 0.05) {
          jelly.alive = false
          points[jelly.slot] += 8
          hits[jelly.slot] += 1
          ctx.emit({ type: 'point', slot: jelly.slot, delta: 8, at: { x: jelly.x, y: jelly.y } })
          ctx.emit({ type: 'sfx', sound: 'pop' })
          continue
        }
      }
      if (jelly.y > 1.15) {
        jelly.alive = false
        misses[jelly.slot] += 1
      }
    }

    return { ...state, jellies, spawned, points, hits, misses, nowMs: frame.tMs }
  },
  draw(state, frame, r) {
    const aspect = frame.aspect
    for (const slot of state.slots) {
      const body = frame.bodies[slot]
      if (body) r.attach('helmet', body, 'head')
    }
    for (const jelly of state.jellies) {
      if (!jelly.alive) continue
      r.sprite('jelly', toIso({ x: jelly.x, y: jelly.y }, aspect), { scale: 1 })
    }
    r.text('Bonk jellyfish with your helmet', toIso({ x: 0.5, y: 0.94 }, aspect), {
      size: 18,
      color: '#d5dcf2',
    })
  },
  hud(state) {
    return state.slots.map((slot) => ({
      label: state.names[slot] ?? 'Kip',
      primary: `${state.points[slot]} pts`,
      cue: 'Bonk!',
      detail: `${state.hits[slot]} popped`,
      color: state.colors[slot] ?? '#7ad7ff',
    }))
  },
  phase(state) {
    return state.nowMs - state.startedAt >= state.durationMs ? 'complete' : 'playing'
  },
  result(state, slot) {
    return { score: pointsScore(state.points[slot] ?? 0, state.hits[slot] ?? 0, state.misses[slot] ?? 0) }
  },
}

export function jellySchedule(state: State): readonly ScheduledDrop[] {
  return state.schedule
}

export function jellyItems(state: State): readonly Jelly[] {
  return state.jellies
}
