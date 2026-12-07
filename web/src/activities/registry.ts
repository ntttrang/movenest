import type { YogaPoseId } from '@movenest/shared'
import { dodgeActivity } from './dodgeActivity'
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
      return squatActivity as ActivityModule<unknown>
    case 'targets':
      return targetsActivity as ActivityModule<unknown>
    case 'dodge':
      return dodgeActivity as ActivityModule<unknown>
    case 'yoga':
      return createYogaActivity(choice.pose) as ActivityModule<unknown>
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
