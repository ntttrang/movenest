import { describe, expect, it } from 'vitest'
import {
  activityFromRoute,
  initialRoute,
  viewKindForRoute,
} from '../mountApp'

describe('mountApp routing helpers', () => {
  it('forces play when camera fixture is present', () => {
    expect(initialRoute('#/', '?camera=fixture:squat')).toEqual({
      name: 'play',
      key: 'exercise:squat',
    })
  })

  it('keeps home without camera query', () => {
    expect(initialRoute('#/', '')).toEqual({ name: 'home' })
    expect(viewKindForRoute({ name: 'family' })).toBe('family')
  })

  it('maps play routes to activity choices', () => {
    expect(activityFromRoute({ name: 'play', key: 'game:duck-jump' })).toEqual({
      id: 'dodge',
    })
    expect(activityFromRoute({ name: 'play', key: 'pose:tree' })).toEqual({
      id: 'yoga',
      pose: 'tree',
    })
  })
})
