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
    expect(activityFromRoute({ name: 'play', key: 'game:dumpling-catch' })).toEqual({
      id: 'catalog',
      key: 'game:dumpling-catch',
    })
    expect(activityFromRoute({ name: 'play', key: 'pose:tree' })).toEqual({
      id: 'catalog',
      key: 'pose:tree',
    })
  })

  it('hides deep links to catalog-hidden activities unless showHidden', () => {
    expect(activityFromRoute({ name: 'play', key: 'game:duck-jump' })).toBeNull()
    expect(activityFromRoute({ name: 'play', key: 'game:rain-maker' })).toBeNull()
    expect(activityFromRoute({ name: 'play', key: 'exercise:reverse-lunge' })).toBeNull()
    expect(activityFromRoute({ name: 'play', key: 'pose:standing-side-bend' })).toBeNull()
    expect(activityFromRoute({ name: 'play', key: 'pose:half-lift' })).toBeNull()
    expect(activityFromRoute({ name: 'play', key: 'game:duck-jump' }, true)).toEqual({
      id: 'dodge',
    })
  })

  it('does not fall back to squat for a hidden fixture deep link', () => {
    // initialRoute keeps the play key; callers must not substitute squat when choice is null.
    expect(
      initialRoute('#/play/game%3Arain-maker', '?camera=fixture:squat'),
    ).toEqual({ name: 'play', key: 'game:rain-maker' })
    expect(activityFromRoute({ name: 'play', key: 'game:rain-maker' })).toBeNull()
  })

  it('does not fall back to squat for unknown or future routes', () => {
    expect(activityFromRoute({ name: 'play', key: 'party:nest-party' })).toBeNull()
    expect(activityFromRoute({ name: 'play', key: 'game:nope' })).toBeNull()
    expect(activityFromRoute({ name: 'party' })).toBeNull()
    expect(activityFromRoute({ name: 'gym', workoutId: 'core' })).toBeNull()
  })
})
