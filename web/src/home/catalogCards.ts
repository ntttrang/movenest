import {
  ACTIVITY_CATALOG,
  type ActivityKey,
  type CatalogEntry,
} from '@movenest/shared'
import type { ActivityChoice } from '../activities/manifest'

/** Cards shown in the GAMES carousel (party + arcade). */
export const GAMES_CAROUSEL_KEYS: ActivityKey[] = [
  'party:nest-party',
  'game:touch-targets',
  'game:duck-jump',
  'game:dumpling-catch',
  'game:jelly-bonk',
  'game:statue-stop',
  'game:rain-maker',
  'game:pancake-stack',
  'game:dragon-paddle',
  'game:lantern-keeper',
  'game:chefs-order',
  'game:ufo-weave',
  'game:comet-patrol',
  'game:rooftop-rush',
]

/** Cards shown in the WORKOUTS carousel (exercises, flows, workouts). */
export const WORKOUTS_CAROUSEL_KEYS: ActivityKey[] = [
  'exercise:squat',
  'pose:tree',
  'pose:warrior2',
  'pose:chair',
  'exercise:reverse-lunge',
  'exercise:jumping-jack',
  'exercise:high-knees',
  'workout:wake-up-five',
  'flow:sunrise-stretch',
  'flow:little-tree',
]

/** Keys that currently have a playable ActivityModule. */
export const PLAYABLE_KEYS = new Set<ActivityKey>([
  'exercise:squat',
  'game:touch-targets',
  'game:duck-jump',
  'pose:tree',
  'pose:warrior2',
  'pose:chair',
])

export interface HomeCard {
  key: ActivityKey
  title: string
  description: string
  family: CatalogEntry['family']
  playable: boolean
  players: CatalogEntry['players']
  minutes: number
}

export function cardFromKey(key: ActivityKey): HomeCard {
  const entry = ACTIVITY_CATALOG[key]
  return {
    key,
    title: entry?.title ?? key,
    description: entry?.description ?? '',
    family: entry?.family ?? 'arcade',
    playable: PLAYABLE_KEYS.has(key),
    players: entry?.players ?? 1,
    minutes: entry?.minutes ?? 2,
  }
}

export function gamesCards(): HomeCard[] {
  return GAMES_CAROUSEL_KEYS.map(cardFromKey)
}

export function workoutsCards(): HomeCard[] {
  return WORKOUTS_CAROUSEL_KEYS.map(cardFromKey)
}

/** Map a catalog play key to today's ActivityChoice. */
export function choiceFromPlayKey(key: string): ActivityChoice | null {
  switch (key) {
    case 'exercise:squat':
      return { id: 'squat' }
    case 'game:touch-targets':
      return { id: 'targets' }
    case 'game:duck-jump':
      return { id: 'dodge' }
    case 'pose:tree':
      return { id: 'yoga', pose: 'tree' }
    case 'pose:warrior2':
      return { id: 'yoga', pose: 'warrior2' }
    case 'pose:chair':
      return { id: 'yoga', pose: 'chair' }
    default:
      return null
  }
}

export function playKeyFromChoice(choice: ActivityChoice): ActivityKey {
  switch (choice.id) {
    case 'squat':
      return 'exercise:squat'
    case 'targets':
      return 'game:touch-targets'
    case 'dodge':
      return 'game:duck-jump'
    case 'yoga':
      return `pose:${choice.pose}`
  }
}
