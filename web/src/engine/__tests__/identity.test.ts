import { describe, expect, it } from 'vitest'
import type { LandmarkLike } from '../../logic/angles'
import { createIdentityTracker } from '../identity'
import { mirrorLandmarksToScreen } from '../body'

function lm(x: number, y: number, visibility = 1): LandmarkLike {
  return { x, y, visibility }
}

function torso(centerX: number, noseY = 0.2): LandmarkLike[] {
  const p = Array.from({ length: 33 }, () => lm(0, 0, 0))
  p[0] = lm(centerX, noseY)
  p[11] = lm(centerX - 0.05, 0.3)
  p[12] = lm(centerX + 0.05, 0.3)
  p[23] = lm(centerX - 0.04, 0.55)
  p[24] = lm(centerX + 0.04, 0.55)
  return p
}

describe('identity tracker', () => {
  it('locks leftmost screen-space pose as slot 0', () => {
    const id = createIdentityTracker(2)
    const rawLeft = torso(0.7, 0.11)
    const rawRight = torso(0.3, 0.22)
    const screen = [rawLeft, rawRight].map(mirrorLandmarksToScreen)
    id.lock(screen)
    const assigned = id.assign(screen)
    expect(assigned[0]![0]!.y).toBeCloseTo(0.11, 2)
    expect(assigned[1]![0]!.y).toBeCloseTo(0.22, 2)
    const leftX = (assigned[0]![11]!.x + assigned[0]![12]!.x) / 2
    const rightX = (assigned[1]![11]!.x + assigned[1]![12]!.x) / 2
    expect(leftX).toBeLessThan(rightX)
  })

  it('keeps slots when players cross (temporal lock)', () => {
    const id = createIdentityTracker(2)
    // Start: A left (raw 0.7 → screen 0.3), B right (raw 0.3 → screen 0.7)
    let rawA = 0.7
    let rawB = 0.3
    const frame = () => {
      const a = mirrorLandmarksToScreen(torso(rawA, 0.11))
      const b = mirrorLandmarksToScreen(torso(rawB, 0.22))
      return [a, b] as LandmarkLike[][]
    }
    id.lock(frame())
    expect(id.assign(frame())[0]![0]!.y).toBeCloseTo(0.11, 2)

    // Walk toward and past each other; detection order stays [A, B].
    const steps = [0.65, 0.6, 0.55, 0.5, 0.45, 0.4, 0.35, 0.3]
    for (const a of steps) {
      rawA = a
      rawB = 1 - a // mirror path so they cross
      const assigned = id.assign(frame())
      expect(assigned[0]![0]!.y).toBeCloseTo(0.11, 2)
      expect(assigned[1]![0]!.y).toBeCloseTo(0.22, 2)
    }

    // Flipped detection order for two frames still sticky.
    rawA = 0.28
    rawB = 0.72
    const a = mirrorLandmarksToScreen(torso(rawA, 0.11))
    const b = mirrorLandmarksToScreen(torso(rawB, 0.22))
    for (let i = 0; i < 2; i++) {
      const assigned = id.assign([b, a])
      expect(assigned[0]![0]!.y).toBeCloseTo(0.11, 2)
    }
  })

  it('reports stable slotCount after lock even if a player briefly leaves', () => {
    const id = createIdentityTracker(2)
    const a = mirrorLandmarksToScreen(torso(0.7, 0.11))
    const b = mirrorLandmarksToScreen(torso(0.3, 0.22))
    id.lock([a, b])
    expect(id.slotCount).toBe(2)
    const one = id.assign([a])
    expect(one.length).toBe(2)
    expect(one.filter(Boolean).length).toBe(1)
  })
})
