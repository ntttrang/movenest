import type { ActivityKey } from '@movenest/shared'
import type { ActivityDefinition } from '../../engine/activity'
import { leftHandPoint, reachHit, rightHandPoint, type Vec2 } from '../../motion/colliders'
import { toIso } from '../../render/renderer'
import { blankRound, paintChip, roundHud, roundOver, type RoundBits } from '../party/kit/round'
import { pointsScore } from '../party/kit/scoring'

const KEY = 'game:chefs-order' as ActivityKey

interface Ingredient {
  x: number
  y: number
  claimed: boolean
}

interface State extends RoundBits {
  nowMs: number
  item: Ingredient | null
  served: number
}

function handsOf(pose: Parameters<typeof leftHandPoint>[0]): Vec2[] {
  const hands: Vec2[] = []
  const left = leftHandPoint(pose)
  const right = rightHandPoint(pose)
  if (left) hands.push(left)
  if (right) hands.push(right)
  return hands
}

export const chefsOrder: ActivityDefinition<State, { durationMs?: number } | undefined> = {
  key: KEY,
  framing: 'upper-body',
  players: { min: 1, max: 2 },
  rules: {
    title: "Chef's Order",
    rule: 'Reach the ingredient. It starts the same distance from both players.',
    demo: 'order',
  },
  durationMs: 30_000,
  init(ctx) {
    return {
      ...blankRound(ctx.slots, ctx.nowMs, ctx.config?.durationMs ?? 30_000),
      nowMs: ctx.nowMs,
      item: null,
      served: 0,
    }
  },
  step(state, frame, ctx) {
    const points: [number, number] = [...state.points]
    const hits: [number, number] = [...state.hits]
    let item = state.item ? { ...state.item } : null
    let served = state.served
    const all: Vec2[] = []
    for (const slot of state.slots) {
      const pose = frame.bodies[slot]?.raw
      if (pose) all.push(...handsOf([...pose]))
    }
    if (!item && all.length > 0) {
      const mid = {
        x: all.reduce((s, h) => s + h.x, 0) / all.length,
        y: all.reduce((s, h) => s + h.y, 0) / all.length,
      }
      // Solo: step the ingredient off the hand so the reach is a real move.
      if (state.slots.length < 2) mid.x = Math.min(0.9, mid.x + 0.22)
      item = { x: mid.x, y: mid.y, claimed: false }
    }
    if (item && !item.claimed) {
      for (const slot of state.slots) {
        const body = frame.bodies[slot]
        const pose = body?.raw
        if (!body || !pose || item.claimed) continue
        const hit = handsOf([...pose]).some((hand) => reachHit(hand, item!, 0.04, body.L))
        if (!hit) continue
        item.claimed = true
        served += 1
        points[slot] = (points[slot] ?? 0) + 1
        hits[slot] = (hits[slot] ?? 0) + 1
        ctx.emit({ type: 'point', slot, delta: 1 })
      }
    }
    return { ...state, nowMs: frame.tMs, item, points, hits, served }
  },
  draw(state, frame, r) {
    const aspect = frame.aspect
    if (state.item && !state.item.claimed) {
      r.ring(toIso({ x: state.item.x, y: state.item.y }, aspect), 0.04, 1, { color: '#ff8c5a' })
    }
    r.text(state.item?.claimed ? 'Served' : 'Reach the ingredient', toIso({ x: 0.5, y: 0.16 }, aspect), {
      size: 18,
      color: '#d5dcf2',
    })
    paintChip('chefs-order-status', state.item?.claimed ? 'Served' : 'Order up')
  },
  hud(state) {
    return roundHud(state, "Chef's order")
  },
  phase(state) {
    return roundOver(state, state.nowMs) ? 'complete' : 'playing'
  },
  result(state, slot) {
    return { score: pointsScore(state.points[slot] ?? 0, state.hits[slot] ?? 0, state.misses[slot] ?? 0) }
  },
}

export function chefsTarget(state: State): Ingredient | null {
  return state.item
}
