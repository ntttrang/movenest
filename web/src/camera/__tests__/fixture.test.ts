import { describe, expect, it } from 'vitest'
import {
  createFixturePlayer,
  parseFixtureBlockMs,
  parseFixtureCameraParam,
  parseTimeScale,
} from '../fixture'
import { listFixtureNames } from '../../engine/__fixtures__'

describe('fixture camera query params', () => {
  it('parses fixture camera names', () => {
    expect(parseFixtureCameraParam('?camera=fixture:squat')).toBe('squat')
    expect(parseFixtureCameraParam('?camera=fixture:standing')).toBe('standing')
    expect(parseFixtureCameraParam('?camera=webcam')).toBeNull()
    expect(parseFixtureCameraParam('')).toBeNull()
  })

  it('shortens workout blocks only for fixture cameras', () => {
    expect(parseFixtureBlockMs('?camera=fixture:squat&blockMs=2000')).toBe(2000)
    expect(parseFixtureBlockMs('?camera=webcam&blockMs=2000')).toBeNull()
    expect(parseFixtureBlockMs('?blockMs=2000')).toBeNull()
    expect(parseFixtureBlockMs('?camera=fixture:squat')).toBeNull()
    expect(parseFixtureBlockMs('?camera=fixture:squat&blockMs=50')).toBeNull()
  })

  it('parses timeScale with sane defaults', () => {
    expect(parseTimeScale('?timeScale=4')).toBe(4)
    expect(parseTimeScale('')).toBe(1)
    expect(parseTimeScale('?timeScale=0')).toBe(1)
    expect(parseTimeScale('?timeScale=-2')).toBe(1)
  })
})

describe('fixture recordings', () => {
  it('lists built-in fixtures', () => {
    expect(listFixtureNames()).toEqual(expect.arrayContaining(['squat', 'standing']))
  })

  it('samples squat-loop poses without MediaPipe', () => {
    const player = createFixturePlayer('squat')
    const a = player.posesAt(0)
    const b = player.posesAt(4000)
    expect(a).toHaveLength(1)
    expect(a[0]).toHaveLength(33)
    expect(b[0]).toHaveLength(33)
    const hipA = (a[0]![23]!.y + a[0]![24]!.y) / 2
    const hipB = (b[0]![23]!.y + b[0]![24]!.y) / 2
    expect(Math.abs(hipB - hipA)).toBeGreaterThan(0.01)
  })
})
