import type { ActivityKey } from '@movenest/shared'
import type { ActivityChoice } from '../activities/manifest'

const GYM_ROUTE_KEYS = new Set<string>([
  'exercise:reverse-lunge',
  'exercise:jumping-jack',
  'exercise:high-knees',
  'exercise:squat-hold',
  'workout:wake-up-five',
  'workout:leg-day-lite',
  'workout:cardio-burst',
])

/** Map a catalog play key to today's ActivityChoice. Kept off the catalog data module. */
export function choiceFromPlayKey(key: string): ActivityChoice | null {
  switch (key) {
    case 'exercise:squat':
      return { id: 'squat' }
    case 'game:touch-targets':
      return { id: 'targets' }
    case 'game:duck-jump':
      return { id: 'dodge' }
    case 'pose:tree':
    case 'pose:warrior2':
    case 'pose:chair':
    case 'pose:mountain':
    case 'pose:warrior1':
    case 'pose:goddess':
    case 'pose:standing-side-bend':
    case 'pose:standing-forward-fold':
    case 'pose:half-lift':
    case 'pose:easy-seat':
    case 'flow:sunrise-stretch':
    case 'flow:little-tree':
      return { id: 'catalog', key }
    case 'game:dumpling-catch':
    case 'game:jelly-bonk':
    case 'game:statue-stop':
    case 'game:rooftop-rush':
    case 'game:comet-patrol':
    case 'game:rain-maker':
    case 'game:pancake-stack':
    case 'game:dragon-paddle':
    case 'game:lantern-keeper':
    case 'game:chefs-order':
    case 'game:ufo-weave':
      return { id: 'catalog', key }
    default:
      if (
        GYM_ROUTE_KEYS.has(key) ||
        key.startsWith('pose:') ||
        key.startsWith('flow:') ||
        key.startsWith('exercise:') ||
        key.startsWith('workout:')
      ) {
        return { id: 'catalog', key: key as ActivityKey }
      }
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
    case 'catalog':
      return choice.key
  }
}
