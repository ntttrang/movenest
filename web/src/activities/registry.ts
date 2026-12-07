/**
 * Activity registry — re-exports the eager manifest and keeps a sync
 * fallback for squat (tests / boot before the first await).
 */
export {
  ACTIVITY_OPTIONS,
  choiceKey,
  loadActivity,
  prefetchActivity,
  prefetchAllActivities,
  type ActivityChoice,
  type ActivityLoaderKey,
} from './manifest'

import { squatActivity } from './squatActivity'
import { fromLegacy, LEGACY_META } from './legacy'
import type { ActivityModule } from './types'
import type { ActivityChoice } from './manifest'
import { loadActivity } from './manifest'

/** Sync accessor for the default squat activity (eager). Prefer loadActivity(). */
export function getActivity(choice: ActivityChoice): ActivityModule<unknown> {
  if (choice.id === 'squat') {
    return fromLegacy(squatActivity, LEGACY_META.squat) as ActivityModule<unknown>
  }
  throw new Error(
    `Activity "${choice.id}" is lazy-loaded — await loadActivity(choice) instead of getActivity()`,
  )
}

/** Resolve any choice (async). Alias kept for call sites that expect registry API. */
export async function resolveActivity(
  choice: ActivityChoice,
): Promise<ActivityModule<unknown>> {
  return loadActivity(choice)
}
