import { describe, expect, it } from 'vitest'
import { parseHash, routeToHash } from '../hash'

describe('hash router', () => {
  it('parses home for empty and slash', () => {
    expect(parseHash('')).toEqual({ name: 'home' })
    expect(parseHash('#')).toEqual({ name: 'home' })
    expect(parseHash('#/')).toEqual({ name: 'home' })
  })

  it('parses family and coach', () => {
    expect(parseHash('#/family')).toEqual({ name: 'family' })
    expect(parseHash('#/coach')).toEqual({ name: 'coach' })
    expect(parseHash('#/phone')).toEqual({ name: 'phone' })
    expect(parseHash('#/phone?code=123456')).toEqual({ name: 'phone' })
  })

  it('parses play keys with encoding', () => {
    expect(parseHash('#/play/exercise%3Asquat')).toEqual({
      name: 'play',
      key: 'exercise:squat',
    })
    expect(parseHash('#/play/game:touch-targets')).toEqual({
      name: 'play',
      key: 'game:touch-targets',
    })
  })

  it('falls back to home on malformed percent-encoding', () => {
    expect(parseHash('#/play/%E0%A4%A')).toEqual({ name: 'home' })
  })

  it('round-trips routeToHash', () => {
    const routes = [
      { name: 'home' as const },
      { name: 'family' as const },
      { name: 'coach' as const },
      { name: 'play' as const, key: 'exercise:squat' },
      { name: 'party' as const },
      { name: 'gym' as const, workoutId: 'wake-up-five' },
      { name: 'yoga' as const, sessionId: 'sunrise-stretch' },
      { name: 'phone' as const },
    ]
    for (const r of routes) {
      expect(parseHash(routeToHash(r))).toEqual(r)
    }
  })
})
