/**
 * Tiny eager manifest: activity keys → labels + lazy chunk loaders.
 * Heavy activity modules (targets, dodge, yoga) load via dynamic import().
 * Squat stays eager so the default activity boots without a network round-trip.
 */
import type { ActivityKey } from '@movenest/shared'
import { squatActivity } from './squatActivity'
import { fromLegacy, LEGACY_META } from './legacy'
import type { ActivityModule } from './types'
import type { PlayableYogaPoseId } from './yogaActivity'

export type ActivityChoice =
  | { id: 'squat' }
  | { id: 'targets' }
  | { id: 'dodge' }
  | { id: 'yoga'; pose: PlayableYogaPoseId }
  | { id: 'catalog'; key: ActivityKey }

export type ActivityLoaderKey = 'squat' | 'targets' | 'dodge' | `yoga:${PlayableYogaPoseId}`

export function choiceKey(choice: ActivityChoice): ActivityLoaderKey | ActivityKey {
  if (choice.id === 'catalog') return choice.key
  return choice.id === 'yoga' ? `yoga:${choice.pose}` : choice.id
}

const squatModule = fromLegacy(squatActivity, LEGACY_META.squat) as ActivityModule<unknown>

type Loader = () => Promise<ActivityModule<unknown>>

const LOADERS: Record<ActivityLoaderKey, Loader> = {
  squat: async () => squatModule,
  targets: async () => {
    const { targetsActivity } = await import('./targetsActivity')
    return fromLegacy(targetsActivity, LEGACY_META.targets) as ActivityModule<unknown>
  },
  dodge: async () => {
    const { dodgeActivity } = await import('./dodgeActivity')
    return fromLegacy(dodgeActivity, LEGACY_META.dodge) as ActivityModule<unknown>
  },
  'yoga:tree': async () => {
    const { createYogaActivity } = await import('./yogaActivity')
    return fromLegacy(
      createYogaActivity('tree'),
      LEGACY_META['yoga-tree'],
    ) as ActivityModule<unknown>
  },
  'yoga:warrior2': async () => {
    const { createYogaActivity } = await import('./yogaActivity')
    return fromLegacy(
      createYogaActivity('warrior2'),
      LEGACY_META['yoga-warrior2'],
    ) as ActivityModule<unknown>
  },
  'yoga:chair': async () => {
    const { createYogaActivity } = await import('./yogaActivity')
    return fromLegacy(
      createYogaActivity('chair'),
      LEGACY_META['yoga-chair'],
    ) as ActivityModule<unknown>
  },
}

const cache = new Map<ActivityLoaderKey, Promise<ActivityModule<unknown>>>()

/** Load (and cache) an activity module; awaits the lazy chunk when needed. */
export function loadActivity(choice: ActivityChoice): Promise<ActivityModule<unknown>> {
  if (choice.id === 'catalog') {
    return Promise.reject(new Error('Catalog games run through the activity runtime'))
  }
  const key = choiceKey(choice) as ActivityLoaderKey
  let pending = cache.get(key)
  if (!pending) {
    pending = LOADERS[key]()
    cache.set(key, pending)
  }
  return pending
}

/** Fire-and-forget prefetch for card/select focus. */
export function prefetchActivity(choice: ActivityChoice): void {
  if (choice.id === 'catalog') {
    // Catalog games use the activity runtime, not legacy loadActivity().
    void import('./catalogManifest')
      .then((m) => m.loadDefinitionByKey(choice.key))
      .catch(() => {
        /* ignore prefetch failures */
      })
    return
  }
  void loadActivity(choice).catch(() => {
    /* ignore prefetch failures */
  })
}

/** Prefetch every playable activity chunk (safe to call on select focus). */
export function prefetchAllActivities(): void {
  for (const { choice } of ACTIVITY_OPTIONS) {
    prefetchActivity(choice)
  }
}

export const ACTIVITY_OPTIONS: Array<{ choice: ActivityChoice; label: string }> = [
  { choice: { id: 'squat' }, label: 'Squats' },
  { choice: { id: 'yoga', pose: 'tree' }, label: 'Yoga · Tree' },
  { choice: { id: 'yoga', pose: 'warrior2' }, label: 'Yoga · Warrior II' },
  { choice: { id: 'yoga', pose: 'chair' }, label: 'Yoga · Chair' },
  { choice: { id: 'catalog', key: 'game:dumpling-catch' }, label: 'Dumpling Catch' },
  { choice: { id: 'catalog', key: 'game:jelly-bonk' }, label: 'Jelly Bonk' },
]
