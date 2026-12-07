import { describe, expect, it } from 'vitest'
import * as fc from 'fast-check'
import {
  standingPose,
  duckPose,
  jumpPose,
  midHipY,
} from '@movenest/shared'
import {
  createDuckJumpState,
  detectDuckJump,
  duckSignal,
  jumpSignal,
  updateDuckJump,
  DUCK_TORSO_THRESHOLD,
  JUMP_TORSO_THRESHOLD,
  DUCK_JUMP_REFRACTORY_MS,
} from '../duckJump'

describe('duckJump', () => {
  it('detects duck and jump on synthetic poses', () => {
    const stand = standingPose()
    const nose0 = stand[0]!.y
    const hip0 = midHipY(stand)!
    expect(detectDuckJump(duckPose(), nose0, hip0)).toBe('duck')
    expect(detectDuckJump(jumpPose(), nose0, hip0)).toBe('jump')
    expect(detectDuckJump(stand, nose0, hip0)).toBeNull()
  })

  it('duck/jump signals use L0', () => {
    expect(duckSignal(0.5, 0.3, 0.25)).toBeCloseTo(0.8)
    expect(jumpSignal(0.4, 0.55, 0.25)).toBeCloseTo(0.6)
  })

  it('edge-triggers once then refractory', () => {
    let s = createDuckJumpState()
    const stand = standingPose()
    const nose0 = stand[0]!.y
    const hip0 = midHipY(stand)!
    s = updateDuckJump(s, stand, nose0, hip0, 0).state
    let r = updateDuckJump(s, duckPose(), nose0, hip0, 16)
    expect(r.output.move).toBe('duck')
    s = r.state
    r = updateDuckJump(s, duckPose(), nose0, hip0, 16 + 50)
    expect(r.output.move).toBeNull()
    expect(r.output.level).toBe('duck')
    // After refractory, still ducked (no new edge)
    r = updateDuckJump(s, duckPose(), nose0, hip0, 16 + DUCK_JUMP_REFRACTORY_MS + 1)
    expect(r.output.move).toBeNull()
  })

  it('jump via both ankles up', () => {
    const stand = standingPose()
    const nose0 = stand[0]!.y
    const hip0 = midHipY(stand)!
    const ankle0 = (stand[27]!.y + stand[28]!.y) / 2
    const posed = standingPose()
    // Keep hips near baseline but lift ankles.
    posed[27] = { ...posed[27]!, y: posed[27]!.y - 0.15 }
    posed[28] = { ...posed[28]!, y: posed[28]!.y - 0.15 }
    expect(
      detectDuckJump(posed, nose0, hip0, { baselineAnkleY: ankle0, L0: 0.25 }),
    ).toBe('jump')
  })

  it.each([
    [DUCK_TORSO_THRESHOLD + 0.01, 'duck'],
    [DUCK_TORSO_THRESHOLD - 0.01, null],
  ] as const)('nose drop ratio boundary %s → %s', (ratio, expected) => {
    const stand = standingPose({ torsoLength: 0.25 })
    const nose0 = stand[0]!.y
    const hip0 = midHipY(stand)!
    const p = standingPose({ torsoLength: 0.25 })
    p[0] = { ...p[0]!, y: nose0 + ratio * 0.25 }
    expect(detectDuckJump(p, nose0, hip0, { L0: 0.25 })).toBe(expected)
  })

  it.each([
    [JUMP_TORSO_THRESHOLD + 0.01, 'jump'],
    [JUMP_TORSO_THRESHOLD - 0.01, null],
  ] as const)('hip rise ratio boundary %s → %s', (ratio, expected) => {
    const stand = standingPose({ torsoLength: 0.25 })
    const nose0 = stand[0]!.y
    const hip0 = midHipY(stand)!
    const p = standingPose({ torsoLength: 0.25, hipY: hip0 - ratio * 0.25 })
    expect(detectDuckJump(p, nose0, hip0, { L0: 0.25 })).toBe(expected)
  })

  it('requires nose visibility', () => {
    const p = duckPose()
    p[0] = { ...p[0]!, visibility: 0.1 }
    const stand = standingPose()
    expect(detectDuckJump(p, stand[0]!.y, midHipY(stand)!)).toBeNull()
  })

  it('property: standing never ducks/jumps', () => {
    fc.assert(
      fc.property(fc.double({ min: 0.4, max: 0.6, noNaN: true }), (hipY) => {
        const stand = standingPose({ hipY, torsoLength: 0.25 })
        return (
          detectDuckJump(stand, stand[0]!.y, midHipY(stand)!, { L0: 0.25 }) === null
        )
      }),
    )
  })

  it('exports roadmap thresholds', () => {
    expect(DUCK_TORSO_THRESHOLD).toBe(0.35)
    expect(JUMP_TORSO_THRESHOLD).toBe(0.15)
    expect(DUCK_JUMP_REFRACTORY_MS).toBe(300)
  })
})
