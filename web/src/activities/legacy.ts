import type { Activity, Score } from '@movenest/shared'
import type { ActivityModule, ActivityHud } from './types'
import type { FramingRequirement } from '../engine/types'

/**
 * Adapter metadata for Phase 1 ActivityModule modules until they are
 * rewritten as ActivityDefinition (roadmap §3.2).
 */
export interface LegacyActivityMeta {
  key: string
  framing: FramingRequirement
  family: 'exercise' | 'game' | 'pose'
}

export const LEGACY_META: Record<string, LegacyActivityMeta> = {
  squat: { key: 'exercise:squat', framing: 'full-body', family: 'exercise' },
  targets: { key: 'game:touch-targets', framing: 'upper-body', family: 'game' },
  dodge: { key: 'game:duck-jump', framing: 'full-body', family: 'game' },
  'yoga-tree': { key: 'pose:tree', framing: 'full-body', family: 'pose' },
  'yoga-warrior2': { key: 'pose:warrior2', framing: 'full-body', family: 'pose' },
  'yoga-chair': { key: 'pose:chair', framing: 'full-body', family: 'pose' },
}

/** Pass-through: Phase 1 modules already satisfy ActivityModule. */
export function fromLegacy<S>(
  module: ActivityModule<S>,
  meta?: LegacyActivityMeta,
): ActivityModule<S> & { legacyMeta?: LegacyActivityMeta } {
  return Object.assign(module, { legacyMeta: meta ?? LEGACY_META[module.id] })
}

export type { Activity, Score, ActivityHud }
