import { describe, expect, it } from 'vitest'
import { LM } from '../../../engine/landmarks'
import type { BodyFrame, FrameInput, Joint } from '../../../engine/types'
import { cometPatrol, stepComet } from '../cometPatrol'

function pose(tMs: number, x: number, lift: { side: 0 | 1; amount: number } | null = null, knees = true, shoulderY = 0.3): FrameInput {
  const joints: Joint[] = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, v: 1 }))
  joints[LM.LEFT_SHOULDER] = { x: x - 0.08, y: shoulderY, v: 1 }
  joints[LM.RIGHT_SHOULDER] = { x: x + 0.08, y: shoulderY, v: 1 }
  joints[LM.LEFT_HIP] = { x: x - 0.06, y: 0.55, v: knees ? 1 : 0 }
  joints[LM.RIGHT_HIP] = { x: x + 0.06, y: 0.55, v: knees ? 1 : 0 }
  joints[LM.LEFT_KNEE] = { x: x - 0.05, y: 0.75 - (lift?.side === 0 ? lift.amount : 0), v: knees ? 1 : 0 }
  joints[LM.RIGHT_KNEE] = { x: x + 0.05, y: 0.75 - (lift?.side === 1 ? lift.amount : 0), v: knees ? 1 : 0 }
  const body: BodyFrame = {
    slot: 0,
    joints,
    raw: joints,
    L: 0.25,
    W: 0.16,
    hipCenter: { x, y: 0.55 },
    shoulderCenter: { x, y: 0.3 },
    regions: { head: true, arms: true, hips: knees, knees, ankles: knees },
    baseline: null,
  }
  return { tMs, dtMs: 16, aspect: 16 / 9, bodies: [body] }
}

describe('comet patrol', () => {
  it('a side-to-side sweep plus jog bursts clears wave 1', () => {
    const def = cometPatrol()
    let state = def.init({
      seed: 1,
      slots: [{ slot: 0, playerId: 'p', name: 'Kip', color: '#3dd6c6', kind: 'human' }],
      difficulty: 'beginner',
      config: undefined,
      nowMs: 0,
    })
    const first = state.comets[0]!.x
    state = stepComet(state, pose(0, first))
    for (let i = 0; i < 10; i++) {
      const side = (Math.floor(i / 2) % 2) as 0 | 1
      state = stepComet(state, pose(200 + i * 220, first, { side, amount: i % 2 === 0 ? 0.22 : 0 }))
    }
    expect(state.hits + state.ammo).toBeGreaterThan(0)
    const targets = state.comets.filter((comet) => comet.alive).map((comet) => comet.x)
    targets.forEach((x, index) => {
      for (let i = 0; i < 24; i++) {
        const side = (i % 4 < 2 ? 0 : 1) as 0 | 1
        state = stepComet(state, pose(3000 + index * 500 + i * 40, x, { side, amount: i % 2 === 0 ? 0.22 : 0 }))
      }
    })
    expect(state.wave).toBeGreaterThan(1)
    expect(state.hits).toBeGreaterThanOrEqual(4)
  })

  it('recharges from the shoulders when the knees are cropped', () => {
    let state = cometPatrol().init({
      seed: 1,
      slots: [{ slot: 0, playerId: 'p', name: 'Kip', color: '#3dd6c6', kind: 'human' }],
      difficulty: 'beginner',
      config: undefined,
      nowMs: 0,
    })
    const L = 0.25
    for (let i = 0; i < 48; i++) {
      const y = 0.3 + 0.04 * L * Math.sin((i / 48) * Math.PI * 2 * 4)
      state = stepComet(state, pose(i * 40, 0.5, null, false, y))
    }
    expect(state.shoulderFallback || state.ammo > 0).toBe(true)
  })
})
