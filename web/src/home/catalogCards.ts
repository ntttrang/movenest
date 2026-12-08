import {
  ACTIVITY_CATALOG,
  type ActivityKey,
  type CatalogEntry,
} from '@movenest/shared'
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
  'workout:leg-day-lite',
  'workout:cardio-burst',
  'workout:core-builder',
  'workout:family-circuit',
  'exercise:squat-hold',
  'exercise:knee-tap',
  'exercise:side-leg-raise',
  'exercise:wall-push-up',
  'exercise:standing-plank',
  'exercise:standing-hip-hinge',
  'flow:sunrise-stretch',
  'flow:little-tree',
  'flow:moon-breath',
  'flow:starlight-rest',
  'flow:warrior-path',
  'flow:balance-builders',
  'flow:desk-unwind',
  'flow:floor-flow',
  'flow:hip-opener',
  'pose:mountain',
  'pose:warrior1',
  'pose:goddess',
  'pose:standing-side-bend',
  'pose:standing-forward-fold',
  'pose:half-lift',
  'pose:easy-seat',
  'pose:reverse-warrior',
  'pose:triangle',
  'pose:extended-side-angle',
  'pose:crescent-lunge',
  'pose:warrior3',
  'pose:dancer',
  'pose:eagle',
  'pose:downward-dog',
  'pose:plank',
  'pose:cobra',
  'pose:childs-pose',
  'pose:cat',
  'pose:cow',
  'pose:low-lunge',
  'pose:bridge',
  'pose:butterfly',
  'pose:seated-forward-fold',
  'pose:seated-twist',
]

/** Keys that currently launch a round (legacy modules or the activity runtime). */
export const PLAYABLE_KEYS = new Set<ActivityKey>([
  'exercise:squat',
  'game:touch-targets',
  'game:duck-jump',
  'game:dumpling-catch',
  'game:jelly-bonk',
  'game:statue-stop',
  'game:rooftop-rush',
  'game:comet-patrol',
  'game:rain-maker',
  'game:pancake-stack',
  'game:dragon-paddle',
  'game:lantern-keeper',
  'game:chefs-order',
  'game:ufo-weave',
  'party:nest-party',
  'pose:tree',
  'pose:warrior2',
  'pose:chair',
  'pose:mountain',
  'pose:warrior1',
  'pose:goddess',
  'pose:standing-side-bend',
  'pose:standing-forward-fold',
  'pose:half-lift',
  'pose:easy-seat',
  'flow:sunrise-stretch',
  'flow:little-tree',
  'exercise:reverse-lunge',
  'exercise:jumping-jack',
  'exercise:high-knees',
  'exercise:squat-hold',
  'workout:wake-up-five',
  'workout:leg-day-lite',
  'workout:cardio-burst',
  'workout:core-builder',
  'workout:family-circuit',
  'exercise:knee-tap',
  'exercise:side-leg-raise',
  'exercise:wall-push-up',
  'exercise:standing-plank',
  'exercise:standing-hip-hinge',
  'flow:moon-breath',
  'flow:starlight-rest',
  'flow:warrior-path',
  'flow:balance-builders',
  'flow:desk-unwind',
  'flow:floor-flow',
  'flow:hip-opener',
  'pose:reverse-warrior',
  'pose:triangle',
  'pose:extended-side-angle',
  'pose:crescent-lunge',
  'pose:warrior3',
  'pose:dancer',
  'pose:eagle',
  'pose:downward-dog',
  'pose:plank',
  'pose:cobra',
  'pose:childs-pose',
  'pose:cat',
  'pose:cow',
  'pose:low-lunge',
  'pose:bridge',
  'pose:butterfly',
  'pose:seated-forward-fold',
  'pose:seated-twist',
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

export { choiceFromPlayKey, playKeyFromChoice } from './playRoute'
