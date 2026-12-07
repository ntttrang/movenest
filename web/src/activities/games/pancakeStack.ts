import type { ActivityKey } from '@movenest/shared'
import type { ActivityDefinition } from '../../engine/activity'
import { createDuckJumpState, updateDuckJump, type DuckJumpState } from '../../motion/duckJump'
import { toIso } from '../../render/renderer'
import { blankRound, paintChip, roundHud, roundOver, type RoundBits } from '../party/kit/round'
import { pointsScore } from '../party/kit/scoring'

const KEY = 'game:pancake-stack' as ActivityKey

interface Cake {
  x: number
  y: number
  stacked: boolean
}

interface State extends RoundBits {
  nowMs: number
  cakes: Cake[]
  duck: [DuckJumpState, DuckJumpState]
  nose0: [number | null, number | null]
  hip0: [number | null, number | null]
  stack: number
}

function bake(): Cake[] {
  const cakes: Cake[] = []
  for (let i = 0; i < 8; i++) {
    cakes.push({ x: i % 2 === 0 ? 0.5 : 0.32, y: 0.58 - i * 0.35, stacked: false })
  }
  return cakes
}

export const pancakeStack: ActivityDefinition<State, { durationMs?: number } | undefined> = {
  key: KEY,
  framing: 'full-body',
  players: { min: 1, max: 2 },
  rules: {
    title: 'Pancake Stack',
    rule: 'Duck as the pancake reaches the pan to stack it.',
    demo: 'stack',
  },
  durationMs: 30_000,
  init(ctx) {
    return {
      ...blankRound(ctx.slots, ctx.nowMs, ctx.config?.durationMs ?? 30_000),
      nowMs: ctx.nowMs,
      cakes: bake(),
      duck: [createDuckJumpState(), createDuckJumpState()],
      nose0: [null, null],
      hip0: [null, null],
      stack: 0,
    }
  },
  step(state, frame, ctx) {
    const dt = frame.dtMs / 1000
    const cakes = state.cakes.map((c) => ({ ...c, y: c.stacked ? c.y : c.y + 0.22 * dt }))
    const duck: [DuckJumpState, DuckJumpState] = [state.duck[0], state.duck[1]]
    const nose0: [number | null, number | null] = [...state.nose0]
    const hip0: [number | null, number | null] = [...state.hip0]
    const points: [number, number] = [...state.points]
    const hits: [number, number] = [...state.hits]
    let stack = state.stack
    for (const slot of state.slots) {
      const body = frame.bodies[slot]
      const pose = body?.raw
      const nose = pose?.[0]
      const hip = body?.hipCenter
      if (!body || !pose || !nose || !hip) continue
      if (nose0[slot] === null) {
        nose0[slot] = nose.y
        hip0[slot] = hip.y
        continue
      }
      const updated = updateDuckJump(duck[slot], [...pose], nose0[slot]!, hip0[slot]!, frame.tMs, {
        L0: body.L,
      })
      duck[slot] = updated.state
      if (updated.output.level !== 'duck') continue
      const cake = cakes.find(
        (c) => !c.stacked && c.y >= 0.48 && c.y <= 0.82 && Math.abs(c.x - hip.x) <= 0.16,
      )
      if (!cake) continue
      cake.stacked = true
      cake.y = 0.7
      stack += 1
      points[slot] = (points[slot] ?? 0) + 1
      hits[slot] = (hits[slot] ?? 0) + 1
      ctx.emit({ type: 'point', slot, delta: 1 })
    }
    return { ...state, nowMs: frame.tMs, cakes, duck, nose0, hip0, points, hits, stack }
  },
  draw(state, frame, r) {
    const aspect = frame.aspect
    for (const cake of state.cakes) {
      if (cake.y < -0.05 || cake.y > 1.05) continue
      r.ring(toIso({ x: cake.x, y: cake.y }, aspect), 0.05, cake.stacked ? 1 : 0.35, {
        color: cake.stacked ? '#e6b15a' : '#f3d7a1',
      })
    }
    r.text(`${state.stack} stacked`, toIso({ x: 0.5, y: 0.9 }, aspect), { size: 18, color: '#d5dcf2' })
    paintChip('pancake-stack-count', `${state.stack} stacked`)
  },
  hud(state) {
    return roundHud(state, 'Duck to stack')
  },
  phase(state) {
    return roundOver(state, state.nowMs) ? 'complete' : 'playing'
  },
  result(state, slot) {
    return { score: pointsScore(state.points[slot] ?? 0, state.hits[slot] ?? 0, state.misses[slot] ?? 0) }
  },
}

export function pancakeCakes(state: State): readonly Cake[] {
  return state.cakes
}
