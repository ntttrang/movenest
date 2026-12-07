import { describe, expect, it } from 'vitest'
import * as fc from 'fast-check'
import { standingPose, withVisibility } from '@movenest/shared'
import {
  createHandsSpanState,
  handsSpan,
  updateHandsSpanCatch,
} from '../handsSpan'

describe('handsSpan', () => {
  it('basket center is wrist midpoint', () => {
    const pose = standingPose()
    const span = handsSpan(pose, 0.25)
    expect(span.valid).toBe(true)
    const wL = pose[15]!
    const wR = pose[16]!
    expect(span.center.x).toBeCloseTo((wL.x + wR.x) / 2)
    expect(span.center.y).toBeCloseTo((wL.y + wR.y) / 2)
  })

  it('clamps width to [0.5L, 2L]', () => {
    const pose = standingPose()
    pose[15] = { x: 0.5, y: 0.5, visibility: 1 }
    pose[16] = { x: 0.51, y: 0.5, visibility: 1 }
    const span = handsSpan(pose, 0.25)
    expect(span.width).toBeCloseTo(0.5 * 0.25)
  })

  it('invalid when wrists missing', () => {
    const pose = withVisibility(standingPose(), { wrists: 0.1 })
    expect(handsSpan(pose, 0.25).valid).toBe(false)
  })

  it('catches object crossing top edge downward', () => {
    const pose = standingPose()
    const span = handsSpan(pose, 0.25)
    let s = createHandsSpanState()
    s = updateHandsSpanCatch(s, span, { x: span.center.x, y: span.topY - 0.05 }).state
    const r = updateHandsSpanCatch(s, span, { x: span.center.x, y: span.topY + 0.05 })
    expect(r.caught).toBe(true)
  })

  it('misses when outside width', () => {
    const pose = standingPose()
    const span = handsSpan(pose, 0.25)
    let s = createHandsSpanState()
    s = updateHandsSpanCatch(s, span, { x: span.center.x + span.width, y: span.topY - 0.05 })
      .state
    const r = updateHandsSpanCatch(s, span, {
      x: span.center.x + span.width,
      y: span.topY + 0.05,
    })
    expect(r.caught).toBe(false)
  })

  it.each([0.1, 0.25, 0.4, 0.5] as const)('width clamp with L=%s', (L) => {
    const pose = standingPose()
    pose[15] = { x: 0, y: 0.5, visibility: 1 }
    pose[16] = { x: 1, y: 0.5, visibility: 1 }
    const span = handsSpan(pose, L)
    expect(span.width).toBeLessThanOrEqual(2 * L + 1e-9)
    expect(span.width).toBeGreaterThanOrEqual(0.5 * L - 1e-9)
  })

  it('property: valid span center between wrists', () => {
    fc.assert(
      fc.property(
        fc.double({ min: 0.1, max: 0.4, noNaN: true }),
        fc.double({ min: 0.6, max: 0.9, noNaN: true }),
        (lx, rx) => {
          const pose = standingPose()
          pose[15] = { x: lx, y: 0.5, visibility: 1 }
          pose[16] = { x: rx, y: 0.5, visibility: 1 }
          const span = handsSpan(pose, 0.25)
          return span.center.x >= lx && span.center.x <= rx
        },
      ),
    )
  })
})
