import type { YogaPoseId } from '@movenest/shared'
import { dodgeActivity } from './dodgeActivity'
import { fromLegacy, LEGACY_META } from './legacy'
import { squatActivity } from './squatActivity'
import { targetsActivity } from './targetsActivity'
import type { ActivityModule } from './types'
import { createYogaActivity } from './yogaActivity'

export type ActivityChoice =
  | { id: 'squat' }
  | { id: 'targets' }
  | { id: 'dodge' }
  | { id: 'yoga'; pose: YogaPoseId }

export function getActivity(choice: ActivityChoice): ActivityModule<unknown> {
  switch (choice.id) {
    case 'squat':
      return fromLegacy(squatActivity, LEGACY_META.squat) as ActivityModule<unknown>
    case 'targets':
      return fromLegacy(targetsActivity, LEGACY_META.targets) as ActivityModule<unknown>
    case 'dodge':
      return fromLegacy(dodgeActivity, LEGACY_META.dodge) as ActivityModule<unknown>
    case 'yoga': {
      const yoga = createYogaActivity(choice.pose)
      return fromLegacy(
        yoga,
        LEGACY_META[`yoga-${choice.pose}`],
      ) as ActivityModule<unknown>
    }
  }
}

export const ACTIVITY_OPTIONS: Array<{ choice: ActivityChoice; label: string }> = [
  { choice: { id: 'squat' }, label: 'Squats' },
  { choice: { id: 'targets' }, label: 'Touch Targets' },
  { choice: { id: 'yoga', pose: 'tree' }, label: 'Yoga · Tree' },
  { choice: { id: 'yoga', pose: 'warrior2' }, label: 'Yoga · Warrior II' },
  { choice: { id: 'yoga', pose: 'chair' }, label: 'Yoga · Chair' },
  { choice: { id: 'dodge' }, label: 'Duck & Jump' },
]
