import { describe, expect, it } from 'vitest'
import { clampIndex, focusedCard, moveCarousel, renderCarouselSection } from '../carousel'
import { cardFromKey, choiceFromPlayKey, gamesCards, PLAYABLE_KEYS } from '../catalogCards'

describe('carousel navigation', () => {
  it('wraps indices', () => {
    expect(clampIndex(-1, 3)).toBe(2)
    expect(clampIndex(3, 3)).toBe(0)
  })

  it('moves across sections with up/down', () => {
    const games = gamesCards()
    const workoutsLen = 3
    let state = moveCarousel({ section: 'games', index: 1 }, 'down', games.length, workoutsLen)
    expect(state.section).toBe('workouts')
    state = moveCarousel(state, 'up', games.length, workoutsLen)
    expect(state.section).toBe('games')
  })

  it('returns the focused card', () => {
    const games = gamesCards()
    const card = focusedCard({ section: 'games', index: 1 }, games, [])
    expect(card?.key).toBe(games[1]!.key)
  })

  it('marks only the active section card as selected', () => {
    const games = gamesCards().slice(0, 2)
    const inactive = renderCarouselSection('Games', games, -1, 'games', {}, null)
    expect(inactive).not.toContain('is-focused')
    expect(inactive).not.toContain('aria-activedescendant')
    expect(inactive).toContain('aria-selected="false"')
    const active = renderCarouselSection('Games', games, 1, 'games', {}, null)
    expect(active).toContain('games-card-1')
    expect(active).toContain('aria-activedescendant="games-card-1"')
    expect(active.match(/is-focused/g)?.length).toBe(1)
  })
})

describe('catalog cards', () => {
  it('marks only shipped activities playable', () => {
    expect(cardFromKey('exercise:squat').playable).toBe(true)
    expect(cardFromKey('game:dumpling-catch').playable).toBe(true)
    expect(cardFromKey('party:nest-party').playable).toBe(true)
    expect(cardFromKey('game:rooftop-rush').playable).toBe(true)
    expect(cardFromKey('game:comet-patrol').playable).toBe(true)
    expect(cardFromKey('game:rain-maker').playable).toBe(true)
    expect(cardFromKey('game:pancake-stack').playable).toBe(true)
    expect(cardFromKey('game:dragon-paddle').playable).toBe(true)
    expect(cardFromKey('game:lantern-keeper').playable).toBe(true)
    expect(cardFromKey('game:chefs-order').playable).toBe(true)
    expect(cardFromKey('game:ufo-weave').playable).toBe(true)
    expect(PLAYABLE_KEYS.has('pose:tree')).toBe(true)
  })

  it('maps play keys to ActivityChoice', () => {
    expect(choiceFromPlayKey('game:duck-jump')).toEqual({ id: 'dodge' })
    expect(choiceFromPlayKey('pose:warrior2')).toEqual({ id: 'catalog', key: 'pose:warrior2' })
    expect(choiceFromPlayKey('flow:sunrise-stretch')).toEqual({
      id: 'catalog',
      key: 'flow:sunrise-stretch',
    })
    expect(choiceFromPlayKey('game:dumpling-catch')).toEqual({
      id: 'catalog',
      key: 'game:dumpling-catch',
    })
    expect(choiceFromPlayKey('game:rain-maker')).toEqual({
      id: 'catalog',
      key: 'game:rain-maker',
    })
    expect(choiceFromPlayKey('party:nest-party')).toBeNull()
  })
})
