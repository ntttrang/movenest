import type { ActivityKey } from '@movenest/shared'
import type { ActivityDefinition } from '../../engine/activity'
import type { Slot } from '../../engine/types'
import { circlesOverlap, headCollider } from '../../motion/colliders'
import { createDuckJumpState, updateDuckJump, type DuckJumpState } from '../../motion/duckJump'
import { createLateralState, updateLateral, type LateralState } from '../../motion/lateral'
import { toIso } from '../../render/renderer'
import { blankRound, paintChip, roundHud, roundOver, type RoundBits } from '../party/kit/round'
import { pointsScore } from '../party/kit/scoring'

const KEY = 'game:ufo-weave' as ActivityKey

interface Rock {
  x: number
  y: number
  resolved: boolean
  grazed: boolean
}

interface Pilot {
  duck: DuckJumpState
  lateral: LateralState
  nose0: number | null
  hip0: number | null
  rocks: Rock[]
  x: number
}

interface State extends RoundBits {
  nowMs: number
  pilot: [Pilot, Pilot]
}

function rocks(): Rock[] {
  return [
    { x: 0.22, y: 0.02, resolved: false, grazed: false },
    { x: 0.78, y: -0.45, resolved: false, grazed: false },
    { x: 0.22, y: -0.95, resolved: false, grazed: false },
  ]
}

function pilot(): Pilot {
  return {
    duck: createDuckJumpState(),
    lateral: createLateralState(),
    nose0: null,
    hip0: null,
    rocks: rocks(),
    x: 0.5,
  }
}

export const ufoWeave: ActivityDefinition<State, { durationMs?: number } | undefined> = {
  key: KEY,
  framing: 'full-body',
  players: { min: 1, max: 2 },
  rules: {
    title: 'UFO Weave',
    rule: 'Steer with your hips, duck under rocks, and weave through.',
    demo: 'weave',
  },
  durationMs: 30_000,
  init(ctx) {
    return {
      ...blankRound(ctx.slots, ctx.nowMs, ctx.config?.durationMs ?? 30_000),
      nowMs: ctx.nowMs,
      pilot: [pilot(), pilot()],
    }
  },
  step(state, frame, ctx) {
    const dt = frame.dtMs / 1000
    const points: [number, number] = [...state.points]
    const hits: [number, number] = [...state.hits]
    const misses: [number, number] = [...state.misses]
    const pilots: [Pilot, Pilot] = [
      { ...state.pilot[0], rocks: state.pilot[0].rocks.map((r) => ({ ...r })) },
      { ...state.pilot[1], rocks: state.pilot[1].rocks.map((r) => ({ ...r })) },
    ]
    for (const slot of state.slots) {
      const body = frame.bodies[slot]
      const pose = body?.raw
      const who = pilots[slot]
      if (!body || !pose || !who) continue
      const nose = pose[0]
      const hip = body.hipCenter
      if (!nose || !hip) continue
      if (who.nose0 === null || who.hip0 === null) {
        who.nose0 = nose.y
        who.hip0 = hip.y
      }
      const nose0 = who.nose0 ?? nose.y
      const hip0 = who.hip0 ?? hip.y
      const ducked = updateDuckJump(who.duck, [...pose], nose0, hip0, frame.tMs, { L0: body.L })
      who.duck = ducked.state
      const steer = updateLateral(who.lateral, hip.x, { aspect: frame.aspect })
      who.lateral = steer.state
      who.x = Math.min(0.92, Math.max(0.08, hip.x + steer.output.aim * 0.04))
      const head = headCollider([...pose], body.L)
      const ducking = ducked.output.level === 'duck'
      for (const rock of who.rocks) {
        if (rock.resolved) continue
        rock.y += 0.55 * dt
        if (
          head &&
          !ducking &&
          circlesOverlap(head, { center: { x: rock.x, y: rock.y }, radius: 0.05 })
        ) {
          rock.grazed = true
        }
        if (rock.y < 0.9) continue
        rock.resolved = true
        if (rock.grazed) {
          misses[slot] = (misses[slot] ?? 0) + 1
        } else {
          points[slot] = (points[slot] ?? 0) + 1
          hits[slot] = (hits[slot] ?? 0) + 1
          ctx.emit({ type: 'point', slot, delta: 1 })
        }
      }
    }
    return { ...state, nowMs: frame.tMs, pilot: pilots, points, hits, misses }
  },
  draw(state, frame, r) {
    const aspect = frame.aspect
    for (const slot of state.slots) {
      const who = state.pilot[slot]
      if (!who) continue
      r.sprite('ufo', toIso({ x: who.x, y: slot === 0 ? 0.42 : 0.62 }, aspect), { scale: 1 })
      for (const rock of who.rocks) {
        if (rock.resolved || rock.y < -0.05 || rock.y > 1) continue
        r.ring(toIso({ x: rock.x, y: rock.y }, aspect), 0.04, 1, { color: '#9aa4b8' })
      }
    }
    paintChip('ufo-weave-status', `${state.points[0] ?? 0} clear`)
  },
  hud(state) {
    return roundHud(state, 'Duck and weave')
  },
  phase(state) {
    return roundOver(state, state.nowMs) ? 'complete' : 'playing'
  },
  result(state, slot) {
    return { score: pointsScore(state.points[slot] ?? 0, state.hits[slot] ?? 0, state.misses[slot] ?? 0) }
  },
}

export function ufoPilot(state: State, slot: Slot): Pilot | undefined {
  return state.pilot[slot]
}
