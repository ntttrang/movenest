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
  /** Display-rate draw with landmark interpolation. */
  draw(view: RunView, nowMs: number): void
  abort(): void
  hud(): readonly SlotHud[]
  takeOutcome(): RoundOutcome | null
  readonly key: ActivityKey
  readonly hideSkeleton: boolean
  readonly phase: string
}

/** Start one catalog activity on the activity runtime (intro → practice? → countdown → play → summary). */
export async function attachCatalog(opts: {
  key: ActivityKey
  slots: readonly SlotInfo[]
  seed?: number
  skipIntro?: boolean
  durationMs?: number
  introMs?: number
  practiceMs?: number
  /** Fixture/test override. Product launches omit this and use catalog minutes. */
  blockMs?: number
  onEvent?: (event: ActivityEvent) => void
}): Promise<CatalogApi> {
  const runtime = createActivityRuntime()
  const def = await runtime.load(opts.key)
  if (def.assets) await def.assets()
  const partyShort = opts.durationMs != null && opts.durationMs <= 30_000 && opts.introMs != null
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
    introMs: opts.introMs ?? (partyShort ? 2000 : undefined),
    practiceMs: opts.practiceMs,
    onEvent: opts.onEvent,
  })
  let reported = false
  return {
    key: opts.key,
    hideSkeleton: opts.key === 'game:dumpling-catch',
    get phase() {
      return run.phase
    },
    tick(poses, tMs, view) {
      // Step poses; optional view kept for callers that have not split the loop yet.
      run.onPoses(poses, tMs)
      if (view) run.draw(view, tMs)
      if (!reported && run.phase === 'summary') {
        reported = true
        return true
      }
      return false
    },
    draw(view, nowMs) {
      run.draw(view, nowMs)
    },
    abort() {
      run.abort()
    },
    hud: () => run.hud(),
    takeOutcome: () => run.takeOutcome(),
  }
}
