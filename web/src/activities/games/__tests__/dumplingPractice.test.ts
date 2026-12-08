import { standingPose } from '@movenest/shared'
import { describe, expect, it } from 'vitest'
import { buildBodyFrame, toJoints } from '../../../engine/body'
import { mulberry32 } from '../../../engine/rng'
import type { FrameInput, Slot } from '../../../engine/types'
import { dumplingCatch, dumplingHint } from '../dumplingCatch'
import { practiceHint } from '../dumpling/howTo'

const KIP = { slot: 0 as Slot, playerId: 'p1', name: 'Kip', color: '#3dd6c6', kind: 'human' as const }

function frame(
  tMs: number,
  pose: ReturnType<typeof standingPose> | null,
  phase: FrameInput['runtimePhase'] = 'practice',
): FrameInput {
  const joints = pose ? toJoints(pose) : null
  return {
    tMs,
    dtMs: 50,
    aspect: 16 / 9,
    runtimePhase: phase,
    bodies: [
      joints ? buildBodyFrame(0, joints, joints, null, 16 / 9) : null,
    ],
  }
}

describe('dumpling practice hints', () => {
  it('says Show both hands when no hands', () => {
    expect(practiceHint({ handsVisible: false, spanValid: false, tooWide: false })).toBe(
      'Show both hands',
    )
  })

  it('says Bring your hands closer when span is invalid', () => {
    expect(practiceHint({ handsVisible: true, spanValid: false, tooWide: true })).toBe(
      'Bring your hands closer',
    )
  })

  it('emits practice-done on a catch during practice', () => {
    let state = dumplingCatch.init({
      seed: 1,
      slots: [KIP],
      difficulty: 'beginner',
      config: {},
      nowMs: 0,
    })
    const events: string[] = []
    // Practice dumpling lands at laneX(0, 0.5) ≈ 0.25
    const x = 0.25
    const pose = standingPose({ centerX: x })
    pose[15] = { x: x - 0.07, y: 0.62, visibility: 1 }
    pose[16] = { x: x + 0.07, y: 0.62, visibility: 1 }
    const rng = mulberry32(1)
    for (let t = 0; t < 8000; t += 50) {
      state = dumplingCatch.step(state, frame(t, pose, 'practice'), {
        rng,
        emit: (e) => events.push(e.type),
      })
      if (events.includes('practice-done')) break
    }
    expect(events).toContain('practice-done')
    expect(dumplingHint(state)).toMatch(/Great|Catch|hands/i)
  })
})
