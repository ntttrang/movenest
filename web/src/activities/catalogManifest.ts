import type { ActivityKey } from '@movenest/shared'
import type { ActivityDefinition } from '../engine/activity'
import { definitionFromLegacy } from './adapt'
import { LEGACY_META } from './legacy'

/**
 * Eager table of lazy loaders. Importing this module does not load game code.
 */
export async function loadDefinitionByKey(
  key: ActivityKey,
): Promise<ActivityDefinition<unknown, unknown>> {
  switch (key) {
    case 'game:dumpling-catch': {
      const mod = await import('./games/dumplingCatch')
      return mod.dumplingCatch as ActivityDefinition<unknown, unknown>
    }
    case 'game:jelly-bonk': {
      const mod = await import('./games/jellyBonk')
      return mod.jellyBonk as ActivityDefinition<unknown, unknown>
    }
    case 'game:statue-stop': {
      const mod = await import('./games/statueStop')
      return mod.statueStop as ActivityDefinition<unknown, unknown>
    }
    case 'game:touch-targets': {
      const { targetsActivity } = await import('./targetsActivity')
      return definitionFromLegacy(targetsActivity, LEGACY_META.targets) as ActivityDefinition<
        unknown,
        unknown
      >
    }
    case 'game:rain-maker': {
      const mod = await import('./games/rainMaker')
      return mod.rainMaker as ActivityDefinition<unknown, unknown>
    }
    case 'game:pancake-stack': {
      const mod = await import('./games/pancakeStack')
      return mod.pancakeStack as ActivityDefinition<unknown, unknown>
    }
    case 'game:dragon-paddle': {
      const mod = await import('./games/dragonPaddle')
      return mod.dragonPaddle as ActivityDefinition<unknown, unknown>
    }
    case 'game:lantern-keeper': {
      const mod = await import('./games/lanternKeeper')
      return mod.lanternKeeper as ActivityDefinition<unknown, unknown>
    }
    case 'game:chefs-order': {
      const mod = await import('./games/chefsOrder')
      return mod.chefsOrder as ActivityDefinition<unknown, unknown>
    }
    case 'game:ufo-weave': {
      const mod = await import('./games/ufoWeave')
      return mod.ufoWeave as ActivityDefinition<unknown, unknown>
    }
    case 'game:comet-patrol': {
      const mod = await import('./games/cometPatrol')
      return mod.cometPatrol() as ActivityDefinition<unknown, unknown>
    }
    case 'game:rooftop-rush': {
      const mod = await import('./rooftop/activity')
      return mod.rooftopActivity() as ActivityDefinition<unknown, unknown>
    }
    case 'game:duck-jump': {
      const { dodgeActivity } = await import('./dodgeActivity')
      return definitionFromLegacy(dodgeActivity, LEGACY_META.dodge) as ActivityDefinition<
        unknown,
        unknown
      >
    }
    default: {
      if (key === 'flow:moon-breath' || key === 'flow:starlight-rest') {
        const breath = await import('./yoga/breath')
        return breath.breathDefinition(key) as ActivityDefinition<unknown, unknown>
      }
      if (key.startsWith('exercise:') || key.startsWith('workout:')) {
        const gym = await import('./gym/session')
        if (gym.isGymKey(key)) {
          return gym.gymDefinition(key) as ActivityDefinition<unknown, unknown>
        }
      }
      const yoga = await import('./yoga/session')
      if (yoga.isYogaKey(key)) {
        return yoga.yogaDefinition(key) as ActivityDefinition<unknown, unknown>
      }
      throw new Error(`No activity definition for ${key}`)
    }
  }
}

const YOGA_PLAYABLE = new Set([
  'pose:mountain',
  'pose:tree',
  'pose:chair',
  'pose:warrior1',
  'pose:warrior2',
  'pose:goddess',
  'pose:standing-side-bend',
  'pose:standing-forward-fold',
  'pose:half-lift',
  'pose:easy-seat',
  'flow:sunrise-stretch',
  'flow:little-tree',
])

export function isRuntimeKey(key: string): boolean {
  return (
    key === 'game:dumpling-catch' ||
    key === 'game:jelly-bonk' ||
    key === 'game:statue-stop' ||
    key === 'game:touch-targets' ||
    key === 'game:duck-jump' ||
    key === 'party:nest-party' ||
    YOGA_PLAYABLE.has(key)
  )
}
