import type { ActivityKey } from '@movenest/shared'
import type { ActivityDefinition } from '../../engine/activity'
import { handsSpan } from '../../motion/handsSpan'
import { toIso } from '../../render/renderer'
import { blankRound, paintChip, roundHud, roundOver, type RoundBits } from '../party/kit/round'
import { pointsScore } from '../party/kit/scoring'

const KEY = 'game:lantern-keeper' as ActivityKey

interface Moth {
  x: number
  y: number
  caught: boolean
}

interface State extends RoundBits {
  nowMs: number
  moths: Moth[]
  kept: number
}

function release(): Moth[] {
  return [
    { x: 0.5, y: 0.55, caught: false },
    { x: 0.22, y: 0.3, caught: false },
    { x: 0.78, y: 0.35, caught: false },
    { x: 0.4, y: 0.22, caught: false },
  ]
}

export const lanternKeeper: ActivityDefinition<State, { durationMs?: number } | undefined> = {
  key: KEY,
  framing: 'upper-body',
  players: { min: 1, max: 2 },
  rules: {
    title: 'Lantern Keeper',
    rule: 'Open your hands so the lantern pulls moths in.',
    demo: 'lantern',
  },
  durationMs: 30_000,
  init(ctx) {
    return {
      ...blankRound(ctx.slots, ctx.nowMs, ctx.config?.durationMs ?? 30_000),
      nowMs: ctx.nowMs,
      moths: release(),
      kept: 0,
    }
  },
  step(state, frame, ctx) {
    const moths = state.moths.map((m) => ({ ...m }))
    const points: [number, number] = [...state.points]
    const hits: [number, number] = [...state.hits]
    let kept = state.kept
    const dt = frame.dtMs / 1000
    for (const slot of state.slots) {
      const body = frame.bodies[slot]
      const pose = body?.raw
      if (!body || !pose) continue
      const span = handsSpan([...pose], Math.max(body.L, 0.05))
      const wL = pose[15]
      const wR = pose[16]
      const open =
        wL && wR ? Math.hypot(wL.x - wR.x, wL.y - wR.y) : 0
      if (!span.valid || open < 0.18) continue
      for (const moth of moths) {
        if (moth.caught) continue
        const dx = span.center.x - moth.x
        const dy = span.center.y - moth.y
        const dist = Math.hypot(dx, dy)
        if (dist < 0.07) {
          moth.caught = true
          kept += 1
          points[slot] = (points[slot] ?? 0) + 1
          hits[slot] = (hits[slot] ?? 0) + 1
          ctx.emit({ type: 'point', slot, delta: 1 })
          continue
        }
        const step = Math.min(dist, 0.55 * dt)
        moth.x += (dx / dist) * step
        moth.y += (dy / dist) * step
      }
    }
    return { ...state, nowMs: frame.tMs, moths, points, hits, kept }
  },
  draw(state, frame, r) {
    const aspect = frame.aspect
    for (const moth of state.moths) {
      if (moth.caught) continue
      r.ring(toIso({ x: moth.x, y: moth.y }, aspect), 0.03, 0.8, { color: '#f6e27a' })
    }
    r.text(`${state.kept} moths`, toIso({ x: 0.5, y: 0.9 }, aspect), { size: 18, color: '#d5dcf2' })
    paintChip('lantern-moths', `${state.kept} moths`)
  },
  hud(state) {
    return roundHud(state, 'Open the lantern')
  },
  phase(state) {
    return roundOver(state, state.nowMs) ? 'complete' : 'playing'
  },
  result(state, slot) {
    return { score: pointsScore(state.points[slot] ?? 0, state.hits[slot] ?? 0, state.misses[slot] ?? 0) }
  },
}

export function lanternMoths(state: State): readonly Moth[] {
  return state.moths
}
