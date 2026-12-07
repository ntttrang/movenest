import type { ActivityKey } from '@movenest/shared'
import type { ActivityEvent, RoundOutcome, SlotHud } from '../engine/activity'
import { createActivityRuntime, type PoseLike, type RunView } from '../engine/runtime'
import type { SlotInfo } from '../engine/types'

export interface CatalogApi {
  tick(
    poses: readonly (readonly PoseLike[] | null)[],
    tMs: number,
    view?: RunView,
  ): boolean
  abort(): void
  hud(): readonly SlotHud[]
  takeOutcome(): RoundOutcome | null
  readonly key: ActivityKey
}

/** Start one catalog activity on the activity runtime (intro → countdown → play → summary). */
export async function attachCatalog(opts: {
  key: ActivityKey
  slots: readonly SlotInfo[]
  seed?: number
  skipIntro?: boolean
  durationMs?: number
  /** Fixture/test override. Product launches omit this and use catalog minutes. */
  blockMs?: number
  onEvent?: (event: ActivityEvent) => void
}): Promise<CatalogApi> {
  const runtime = createActivityRuntime()
  const def = await runtime.load(opts.key)
  const run = runtime.start(def, {
    seed: opts.seed,
    slots: opts.slots,
    difficulty: 'beginner',
    config: {
      durationMs: opts.durationMs ?? def.durationMs ?? 30_000,
      ...(opts.blockMs != null ? { blockMs: opts.blockMs } : {}),
    },
    timeScale: 1,
    skipIntro: opts.skipIntro,
    durationMs: opts.durationMs ?? def.durationMs ?? 30_000,
    onEvent: opts.onEvent,
  })
  let reported = false
  return {
    key: opts.key,
    tick(poses, tMs, view) {
      run.onPoses(poses, tMs, view)
      if (!reported && run.phase === 'summary') {
        reported = true
        return true
      }
      return false
    },
    abort() {
      run.abort()
    },
    hud: () => run.hud(),
    takeOutcome: () => run.takeOutcome(),
  }
}
