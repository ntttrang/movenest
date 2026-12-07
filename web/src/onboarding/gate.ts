import { ACTIVITY_CATALOG } from '@movenest/shared'
import type { ActivityChoice } from '../activities/registry'
import { LEGACY_META } from '../activities/legacy'
import type { FramingRequirement } from '../engine/types'

/** Framing requirement for the current activity choice. */
export function framingForChoice(choice: ActivityChoice): FramingRequirement {
  if (choice.id === 'yoga') {
    return LEGACY_META[`yoga-${choice.pose}`]?.framing ?? 'full-body'
  }
  if (choice.id === 'catalog') {
    return ACTIVITY_CATALOG[choice.key]?.framing ?? 'full-body'
  }
  return LEGACY_META[choice.id]?.framing ?? 'full-body'
}

/**
 * Whether to run Ready Check before countdown.
 * - `?ready=1` forces it (fixture e2e for onboarding)
 * - `?ready=0` / `?skipReady=1` skips
 * - fixture/demo deep-links skip by default so existing smoke stays fast
 */
export function wantsReadyCheck(search = location.search, opts: {
  hasFixture?: boolean
  isDemo?: boolean
} = {}): boolean {
  const params = new URLSearchParams(search)
  if (params.get('ready') === '1') return true
  if (params.get('ready') === '0' || params.get('skipReady') === '1') return false
  if (opts.hasFixture || opts.isDemo) return false
  return true
}
