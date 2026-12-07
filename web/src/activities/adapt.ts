import type { ActivityKey } from '@movenest/shared'
import { activityFromKey } from '@movenest/shared'
import type { ActivityDefinition, RendererLike } from '../engine/activity'
import type { FrameInput, Slot } from '../engine/types'
import type { LegacyActivityMeta } from './legacy'
import type { ActivityModule, LandmarkLike } from './types'

function posesOf(frame: FrameInput): LandmarkLike[][] {
  return frame.bodies.map((body) =>
    body ? body.joints.map((j) => ({ x: j.x, y: j.y, visibility: j.v })) : [],
  )
}

/** Run a Phase 1 ActivityModule through ActivityRuntime without rewriting it. */
export function definitionFromLegacy<S>(
  mod: ActivityModule<S>,
  meta: LegacyActivityMeta,
): ActivityDefinition<S, { durationMs?: number }> {
  const key = meta.key as ActivityKey
  return {
    key,
    framing: meta.framing,
    players: { min: 1, max: 2 },
    durationMs: 30_000,
    rules: {
      title: mod.label,
      rule: mod.label,
      demo: meta.family === 'pose' ? 'pose' : 'reach',
    },
    init(ctx) {
      const humans = ctx.slots.filter((s) => s.kind === 'human').length || 1
      return mod.init(humans, ctx.nowMs)
    },
    step(state, frame) {
      return mod.step(state, posesOf(frame), frame.tMs)
    },
    draw(state, _frame, r: RendererLike) {
      mod.draw?.(r.ctx, state, r.w, r.h)
    },
    hud(state) {
      return mod.hud(state)
    },
    phase(state) {
      return mod.isComplete?.(state) ? 'complete' : 'playing'
    },
    result(state, slot: Slot) {
      const score = mod.result(state, slot)
      if (!score) return null
      return { score }
    },
  }
}

export function activityForLegacy(meta: LegacyActivityMeta) {
  return activityFromKey(meta.key as ActivityKey)
}
