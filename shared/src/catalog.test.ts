import { describe, expect, it } from 'vitest'
import { ACTIVITY_CATALOG, ACTIVITY_KEYS } from './catalogData.js'
import {
  CATALOG_VERSION,
  activityFromKey,
  activityKey,
  activityRankRules,
  isActivityKey,
  isActivityVisible,
  showHiddenFromSearch,
  visibleCatalogKeys,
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

  it('keeps five arcade games visible and marks the rest hidden', () => {
    const visibleGames = ACTIVITY_KEYS.filter(
      (key) => key.startsWith('game:') && !ACTIVITY_CATALOG[key].hidden,
    )
    expect(visibleGames.sort()).toEqual(
      [
        'game:dragon-paddle',
        'game:dumpling-catch',
        'game:jelly-bonk',
        'game:rooftop-rush',
        'game:statue-stop',
      ].sort(),
    )
    expect(ACTIVITY_CATALOG['game:touch-targets'].hidden).toBe(true)
    expect(ACTIVITY_CATALOG['game:comet-patrol'].hidden).toBe(true)
    expect(ACTIVITY_CATALOG['game:rain-maker'].hidden).toBe(true)
  })

  it('hides trimmed workouts and yoga while keeping circuit/session steps in the catalog', () => {
    expect(ACTIVITY_CATALOG['exercise:squat'].hidden).toBeUndefined()
    expect(ACTIVITY_CATALOG['exercise:jumping-jack'].hidden).toBeUndefined()
    expect(ACTIVITY_CATALOG['exercise:high-knees'].hidden).toBeUndefined()
    expect(ACTIVITY_CATALOG['workout:wake-up-five'].hidden).toBeUndefined()
    expect(ACTIVITY_CATALOG['workout:family-circuit'].hidden).toBeUndefined()
    expect(ACTIVITY_CATALOG['exercise:reverse-lunge'].hidden).toBe(true)
    expect(ACTIVITY_CATALOG['workout:leg-day-lite'].hidden).toBe(true)
    expect(ACTIVITY_CATALOG['pose:mountain'].hidden).toBeUndefined()
    expect(ACTIVITY_CATALOG['pose:goddess'].hidden).toBeUndefined()
    expect(ACTIVITY_CATALOG['flow:little-tree'].hidden).toBeUndefined()
    expect(ACTIVITY_CATALOG['flow:moon-breath'].hidden).toBeUndefined()
    expect(ACTIVITY_CATALOG['pose:warrior1'].hidden).toBe(true)
    expect(ACTIVITY_CATALOG['flow:starlight-rest'].hidden).toBe(true)
    // Hidden steps remain addressable so circuits/sessions can still load them.
    expect(isActivityKey('exercise:squat-hold')).toBe(true)
    expect(isActivityKey('pose:easy-seat')).toBe(true)
  })

  it('filters visible keys and honors ?showHidden=1', () => {
    expect(showHiddenFromSearch('?showHidden=1')).toBe(true)
    expect(showHiddenFromSearch('')).toBe(false)
    expect(isActivityVisible('game:dumpling-catch')).toBe(true)
    expect(isActivityVisible('game:rain-maker')).toBe(false)
    expect(isActivityVisible('game:rain-maker', true)).toBe(true)
    expect(visibleCatalogKeys()).toContain('party:nest-party')
    expect(visibleCatalogKeys()).not.toContain('game:touch-targets')
    expect(visibleCatalogKeys(true)).toContain('game:touch-targets')
  })
})
