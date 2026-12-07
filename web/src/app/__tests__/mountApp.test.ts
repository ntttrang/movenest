import { describe, expect, it } from 'vitest'
import {
  activityFromRoute,
  initialRoute,
  viewKindForRoute,
} from '../mountApp'

describe('mountApp routing helpers', () => {
  it('forces play for empty-hash fixture deep links', () => {
    expect(initialRoute('', '?camera=fixture:squat')).toEqual({
      name: 'play',
      key: 'exercise:squat',
    })
    expect(initialRoute('#', '?camera=fixture:squat')).toEqual({
      name: 'play',
      key: 'exercise:squat',
    })
  })

  it('lets explicit #/ leave a fixture play session', () => {
    expect(initialRoute('#/', '?camera=fixture:squat')).toEqual({ name: 'home' })
    expect(initialRoute('#/family', '?camera=fixture:standing')).toEqual({
      name: 'family',
    })
  })

  it('keeps home without camera query', () => {
    expect(initialRoute('#/', '')).toEqual({ name: 'home' })
    expect(viewKindForRoute({ name: 'family' })).toBe('family')
    expect(viewKindForRoute({ name: 'party' })).toBe('play')
  })

  it('maps play routes to activity choices', () => {
    expect(activityFromRoute({ name: 'play', key: 'game:duck-jump' })).toEqual({
      id: 'dodge',
    })
    expect(activityFromRoute({ name: 'play', key: 'pose:tree' })).toEqual({
      id: 'catalog',
      key: 'pose:tree',
    })
  })

  it('does not fall back to squat for unknown or future routes', () => {
    expect(activityFromRoute({ name: 'play', key: 'party:nest-party' })).toBeNull()
    expect(activityFromRoute({ name: 'play', key: 'game:nope' })).toBeNull()
    expect(activityFromRoute({ name: 'party' })).toBeNull()
    expect(activityFromRoute({ name: 'gym', workoutId: 'core' })).toBeNull()
  })
})
