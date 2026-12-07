import { describe, expect, it } from 'vitest'
import * as fc from 'fast-check'
import { standingPose, withVisibility } from '@movenest/shared'
import {
  checkFraming,
  checkFramingEngine,
  poseBBox,
  FRAMING_HEIGHT_MIN,
  FRAMING_HEIGHT_MAX,
  FRAMING_LUMA_MIN,
} from '../framing'

describe('framing', () => {
  it('ok for full standing pose', () => {
    const r = checkFraming(standingPose())
    expect(r.ok).toBe(true)
    expect(r.bboxOk).toBe(true)
  })

  it('engine re-export matches missing knees', () => {
    const pose = withVisibility(standingPose(), { knees: 0.1, ankles: 0.1 })
    const a = checkFramingEngine(pose)
    expect(a.ok).toBe(false)
  })

  it('step back when bbox too tall', () => {
    const r = checkFraming(standingPose(), { bboxHeight: 0.95, centerX: 0.5 })
    expect(r.bboxOk).toBe(false)
    expect(r.messages).toContain('step back')
  })

  it('step closer when bbox too short', () => {
    const r = checkFraming(standingPose(), { bboxHeight: 0.2, centerX: 0.5 })
    expect(r.messages).toContain('step closer')
  })

  it('off-center messages', () => {
    const r = checkFraming(standingPose(), { bboxHeight: 0.6, centerX: 0.05 })
    expect(r.centerOk).toBe(false)
    expect(r.messages.some((m) => m.includes('step'))).toBe(true)
  })

  it('more light when luma low', () => {
    const r = checkFraming(standingPose(), { meanLuma: 0.1 })
    expect(r.lightingOk).toBe(false)
    expect(r.messages).toContain('more light')
  })

  it('side-floor asks to turn sideways when upright', () => {
    const r = checkFraming(standingPose(), { requirement: 'side-floor' })
    expect(r.sideOk).toBe(false)
    expect(r.messages).toContain('turn sideways')
  })

  it.each([
    [FRAMING_HEIGHT_MIN, true],
    [FRAMING_HEIGHT_MAX, true],
    [FRAMING_HEIGHT_MIN - 0.01, false],
    [FRAMING_HEIGHT_MAX + 0.01, false],
  ] as const)('bbox height %s → bboxOk=%s', (h, ok) => {
    const r = checkFraming(standingPose(), { bboxHeight: h, centerX: 0.5 })
    expect(r.bboxOk).toBe(ok)
  })

  it('poseBBox returns height/center', () => {
    const box = poseBBox(standingPose())
    expect(box).not.toBeNull()
    expect(box!.height).toBeGreaterThan(0)
  })

  it('property: luma above min ⇒ lightingOk', () => {
    fc.assert(
      fc.property(fc.double({ min: FRAMING_LUMA_MIN + 0.01, max: 1, noNaN: true }), (luma) => {
        return checkFraming(standingPose(), { meanLuma: luma }).lightingOk
      }),
    )
  })

  it('upper-body requirement tolerates missing knees', () => {
    const pose = withVisibility(standingPose(), { knees: 0, ankles: 0, hips: 0 })
    const r = checkFraming(pose, { requirement: 'upper-body', bboxHeight: 0.6, centerX: 0.5 })
    expect(r.ok).toBe(true)
  })
})
