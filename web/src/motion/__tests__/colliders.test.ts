import { describe, expect, it } from 'vitest'
import * as fc from 'fast-check'
import { standingPose, armsUpPose } from '@movenest/shared'
import {
  circlesOverlap,
  handPoint,
  headCollider,
  leftHandPoint,
  reachHit,
  rightHandPoint,
} from '../colliders'

describe('colliders', () => {
  it('builds head collider from nose/ears', () => {
    const pose = standingPose()
    const c = headCollider(pose, 0.25)
    expect(c).not.toBeNull()
    expect(c!.radius).toBeGreaterThanOrEqual(0.28 * 0.25)
  })

  it('handPoint extends 0.35 along index', () => {
    const p = handPoint({ x: 0, y: 0, visibility: 1 }, { x: 1, y: 0, visibility: 1 })
    expect(p).toEqual({ x: 0.35, y: 0 })
  })

  it('left/right hand points from pose', () => {
    const pose = armsUpPose()
    expect(leftHandPoint(pose)).not.toBeNull()
    expect(rightHandPoint(pose)).not.toBeNull()
  })

  it('reachHit uses r_t + 0.18L', () => {
    expect(reachHit({ x: 0, y: 0 }, { x: 0.1, y: 0 }, 0, 1)).toBe(true)
    expect(reachHit({ x: 0, y: 0 }, { x: 0.3, y: 0 }, 0, 1)).toBe(false)
  })

  it.each([
    [0, 0, 0.1, 0, 0.05, 0.05, true],
    [0, 0, 0.1, 1, 0, 0.1, false],
  ] as const)(
    'circlesOverlap cases',
    (ax, ay, ar, bx, by, br, expected) => {
      expect(
        circlesOverlap(
          { center: { x: ax, y: ay }, radius: ar },
          { center: { x: bx, y: by }, radius: br },
        ),
      ).toBe(expected)
    },
  )

  it('property: reach symmetric in distance', () => {
    fc.assert(
      fc.property(
        fc.double({ min: 0, max: 1, noNaN: true }),
        fc.double({ min: 0.05, max: 0.5, noNaN: true }),
        (d, L) => {
          const hit = reachHit({ x: 0, y: 0 }, { x: d, y: 0 }, 0, L)
          return hit === d <= 0.18 * L
        },
      ),
    )
  })

  it('returns null head without nose', () => {
    const pose = standingPose({ visibility: { nose: 0 } })
    expect(headCollider(pose, 0.25)).toBeNull()
  })
})
