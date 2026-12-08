import { describe, expect, it } from 'vitest'
import { ACTIVITY_CATALOG, ACTIVITY_KEYS } from './catalogData.js'
import {
  CATALOG_VERSION,
  activityFromKey,
  activityKey,
  activityRankRules,
  isActivityKey,
} from './catalog.js'

describe('activityKey', () => {
  it('maps v1 shapes to catalog keys', () => {
    expect(activityKey({ kind: 'squat' })).toBe('exercise:squat')
    expect(activityKey({ kind: 'targets' })).toBe('game:touch-targets')
    expect(activityKey({ kind: 'dodge' })).toBe('game:duck-jump')
    expect(activityKey({ kind: 'yoga', pose: 'tree' })).toBe('pose:tree')
    expect(activityKey({ kind: 'yoga', pose: 'warrior2' })).toBe('pose:warrior2')
    expect(activityKey({ kind: 'yoga', pose: 'chair' })).toBe('pose:chair')
  })

  it('maps v2 shapes to catalog keys', () => {
    expect(activityKey({ kind: 'game', game: 'dumpling-catch' })).toBe('game:dumpling-catch')
    expect(activityKey({ kind: 'exercise', exercise: 'wall-push-up' })).toBe(
      'exercise:wall-push-up',
    )
    expect(activityKey({ kind: 'exercise', exercise: 'standing-plank' })).toBe(
      'exercise:standing-plank',
    )
    expect(activityKey({ kind: 'exercise', exercise: 'standing-hip-hinge' })).toBe(
      'exercise:standing-hip-hinge',
    )
    expect(activityKey({ kind: 'workout', workout: 'wake-up-five' })).toBe('workout:wake-up-five')
    expect(activityKey({ kind: 'flow', session: 'sunrise-stretch' })).toBe('flow:sunrise-stretch')
    expect(activityKey({ kind: 'party' })).toBe('party:nest-party')
  })

  it('round-trips through activityFromKey for catalog keys', () => {
    expect(activityKey(activityFromKey('exercise:squat'))).toBe('exercise:squat')
    expect(activityKey(activityFromKey('game:touch-targets'))).toBe('game:touch-targets')
    expect(activityKey(activityFromKey('pose:tree'))).toBe('pose:tree')
    expect(activityKey(activityFromKey('party:nest-party'))).toBe('party:nest-party')
  })
})

describe('ACTIVITY_CATALOG', () => {
  it('exports version and standing exercise ids (Decision 11)', () => {
    expect(CATALOG_VERSION).toBe(1)
    expect(isActivityKey('exercise:wall-push-up')).toBe(true)
    expect(isActivityKey('exercise:standing-plank')).toBe(true)
    expect(isActivityKey('exercise:standing-hip-hinge')).toBe(true)
    expect(isActivityKey('exercise:push-up')).toBe(false)
    expect(ACTIVITY_CATALOG['party:nest-party'].scoreKind).toBe('match')
    expect(ACTIVITY_CATALOG['game:rooftop-rush'].better).toBe('lower')
    expect(ACTIVITY_CATALOG['game:rooftop-rush'].combine).toBe('min')
    for (const key of ACTIVITY_KEYS) {
      expect(isActivityKey(key)).toBe(true)
      expect(activityRankRules(key)).toEqual({
        combine: ACTIVITY_CATALOG[key].combine,
        better: ACTIVITY_CATALOG[key].better,
      })
    }
    expect(isActivityKey('exercise:push-up')).toBe(false)
  })
})
