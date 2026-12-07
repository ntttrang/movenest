import type { ActivityKey } from '@movenest/shared'
import type { ActivityDefinition } from '../../engine/activity'
import { LM } from '../../engine/landmarks'
import { createArmPumpState, updateArmPump, type ArmPumpState } from '../../motion/armPump'
import { toIso } from '../../render/renderer'
import { blankRound, paintChip, roundHud, roundOver, type RoundBits } from '../party/kit/round'
import { pointsScore } from '../party/kit/scoring'

const KEY = 'game:dragon-paddle' as ActivityKey

interface State extends RoundBits {
  nowMs: number
  pump: [ArmPumpState, ArmPumpState]
  boat: [number, number]
}

export const dragonPaddle: ActivityDefinition<State, { durationMs?: number } | undefined> = {
  key: KEY,
  framing: 'upper-body',
  players: { min: 1, max: 2 },
  rules: {
    title: 'Dragon Paddle',
    rule: 'Pump your arms to paddle the dragon boat.',
    demo: 'paddle',
  },
  durationMs: 30_000,
  init(ctx) {
    return {
      ...blankRound(ctx.slots, ctx.nowMs, ctx.config?.durationMs ?? 30_000),
      nowMs: ctx.nowMs,
      pump: [createArmPumpState(), createArmPumpState()],
      boat: [0.2, 0.2],
    }
  },
  step(state, frame, ctx) {
    const pump: [ArmPumpState, ArmPumpState] = [state.pump[0], state.pump[1]]
    const boat: [number, number] = [...state.boat]
    const points: [number, number] = [...state.points]
    const hits: [number, number] = [...state.hits]
    for (const slot of state.slots) {
      const body = frame.bodies[slot]
      const pose = body?.raw
      if (!body || !pose) continue
      const shoulderL = pose[LM.LEFT_SHOULDER]
      const shoulderR = pose[LM.RIGHT_SHOULDER]
      const wristL = pose[LM.LEFT_WRIST]
      const wristR = pose[LM.RIGHT_WRIST]
      const updated = updateArmPump(
        pump[slot],
        {
          left: shoulderL && wristL ? { wristY: wristL.y, shoulderY: shoulderL.y } : null,
          right: shoulderR && wristR ? { wristY: wristR.y, shoulderY: shoulderR.y } : null,
          L: Math.max(body.L, 0.05),
        },
        frame.tMs,
      )
      pump[slot] = updated.state
      const strokes = (updated.output.leftCycle ? 1 : 0) + (updated.output.rightCycle ? 1 : 0)
      if (strokes === 0) continue
      points[slot] = (points[slot] ?? 0) + strokes
      hits[slot] = (hits[slot] ?? 0) + strokes
      boat[slot] = Math.min(0.92, (boat[slot] ?? 0.2) + 0.06 * strokes)
      ctx.emit({ type: 'point', slot, delta: strokes })
    }
    return { ...state, nowMs: frame.tMs, pump, boat, points, hits }
  },
  draw(state, frame, r) {
    const aspect = frame.aspect
    for (const slot of state.slots) {
      r.sprite('dragon', toIso({ x: state.boat[slot] ?? 0.2, y: slot === 0 ? 0.62 : 0.78 }, aspect), {
        scale: 1.2,
      })
    }
    paintChip('dragon-boat', `Boat ${Math.round((state.boat[0] ?? 0) * 100)}`)
  },
  hud(state) {
    return roundHud(state, 'Paddle!')
  },
  phase(state) {
    return roundOver(state, state.nowMs) ? 'complete' : 'playing'
  },
  result(state, slot) {
    return { score: pointsScore(state.points[slot] ?? 0, state.hits[slot] ?? 0, state.misses[slot] ?? 0) }
  },
}

export function dragonBoat(state: State): readonly [number, number] {
  return state.boat
}
