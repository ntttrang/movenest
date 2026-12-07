import type { ActivityKey, Difficulty } from '@movenest/shared'
import type { ActivityDefinition, OutlineSeg, SlotHud } from '../../engine/activity'
import { toIso } from '../../render/renderer'
import type { FrameInput, Vec2 } from '../../engine/types'
import {
  SEGMENT_TAU_DEG,
  matchSegments,
  unit,
  type SegmentMatch,
} from '../../motion/segmentMatch'
import { createStillnessState, updateStillness, type StillnessState } from '../../motion/stillness'
import {
  LITTLE_TREE_POSES,
  SUNRISE_POSES,
  YOGA_LIBRARY,
  type YogaPoseDef,
  type YogaPoseId,
} from './poses'

interface YogaState {
  poses: YogaPoseDef[]
  index: number
  holdMs: number
  bestHoldMs: number
  matchSum: number
  matchFrames: number
  posesHeld: number
  lastT: number
  still: StillnessState
  spoken: boolean
  live: SegmentMatch | null
  difficulty: Difficulty
}

function posesFor(key: ActivityKey): YogaPoseDef[] {
  if (key === 'flow:sunrise-stretch') return SUNRISE_POSES.map((id) => YOGA_LIBRARY[id])
  if (key === 'flow:little-tree') return LITTLE_TREE_POSES.map((id) => YOGA_LIBRARY[id])
  const id = key.slice('pose:'.length) as YogaPoseId
  const pose = YOGA_LIBRARY[id]
  if (!pose) throw new Error(`Unknown yoga key ${key}`)
  return [pose]
}

function paintDom(match: SegmentMatch | null): void {
  if (typeof document === 'undefined') return
  const stage = document.getElementById('stage')
  if (!stage) return
  let list = document.getElementById('yoga-outline')
  if (!list) {
    list = document.createElement('ul')
    list.id = 'yoga-outline'
    stage.append(list)
  }
  list.replaceChildren()
  for (const seg of match?.segments ?? []) {
    const li = document.createElement('li')
    li.dataset.seg = seg.seg
    li.dataset.match = seg.matched ? '1' : '0'
    li.textContent = seg.seg
    list.append(li)
  }
}

function ghost(def: YogaPoseDef, hip: Vec2, L: number, match: SegmentMatch | null): OutlineSeg[] {
  const scores = new Map(match?.segments.map((s) => [s.seg, s.matched]) ?? [])
  const lines: OutlineSeg[] = []
  let cursor = hip
  for (const target of def.segments) {
    const dir = unit(target.dir) ?? { x: 0, y: 1 }
    const flipped = match?.flipped ? { x: -dir.x, y: dir.y } : dir
    const length = target.seg === 'torso' ? L : L * 0.65
    const end = { x: cursor.x + flipped.x * length, y: cursor.y + flipped.y * length }
    lines.push({
      a: cursor,
      b: end,
      color: scores.get(target.seg) ? '#3dd6c6' : '#ffb020',
    })
    if (target.seg === 'torso') cursor = end
  }
  return lines
}

export function yogaDefinition(key: ActivityKey): ActivityDefinition<YogaState, { durationMs?: number }> {
  const flow = key.startsWith('flow:')
  return {
    key,
    framing: key === 'pose:easy-seat' ? 'upper-body' : 'full-body',
    players: { min: 1, max: 1 },
    durationMs: flow ? 36_000 : 20_000,
    rules: {
      title: flow ? (key === 'flow:little-tree' ? 'Little Tree Adventure' : 'Sunrise Stretch') : posesFor(key)[0]!.title,
      rule: 'Match the outline. The hold counts only while you are still.',
      demo: 'pose',
    },
    init(ctx) {
      return {
        poses: posesFor(key),
        index: 0,
        holdMs: 0,
        bestHoldMs: 0,
        matchSum: 0,
        matchFrames: 0,
        posesHeld: 0,
        lastT: -1,
        still: createStillnessState(),
        spoken: false,
        live: null,
        difficulty: ctx.difficulty,
      }
    },
    step(state, frame, ctx) {
      const pose = state.poses[state.index]
      if (!pose) return state
      if (!state.spoken) {
        state.spoken = true
        ctx.emit({ type: 'cue', slot: 0, cue: pose.title, speak: true })
      }
      const dt = state.lastT >= 0 ? Math.max(0, frame.tMs - state.lastT) : 0
      state.lastT = frame.tMs
      const body = frame.bodies[0]
      if (!body) return state
      const landmarks = body.raw.map((j) => ({ x: j.x, y: j.y, visibility: j.v }))
      const tau = SEGMENT_TAU_DEG[state.difficulty]
      const live = matchSegments(landmarks, pose.segments, tau)
      state.live = live
      const required = pose.segments.filter((s) => s.required !== false).length
      const hit = live.segments.filter((s) => s.matched).length
      state.matchSum += required > 0 ? hit / required : 0
      state.matchFrames += 1
      const stillness = updateStillness(state.still, landmarks, body.L || 0.25, frame.tMs, {
        beginner: state.difficulty === 'beginner',
      })
      state.still = stillness.state
      const quiet = stillness.output.still && !stillness.output.moving
      if (live.matched && quiet) {
        state.holdMs += dt
        state.bestHoldMs = Math.max(state.bestHoldMs, state.holdMs)
        if (state.holdMs >= pose.holdMs && state.posesHeld <= state.index) {
          state.posesHeld += 1
          ctx.emit({ type: 'hold', slot: 0, state: 'complete' })
          if (state.index + 1 < state.poses.length) {
            state.index += 1
            state.holdMs = 0
            state.spoken = false
          }
        }
      }
      return state
    },
    draw(state, frame, r) {
      const pose = state.poses[state.index]
      const body = frame.bodies[0]
      paintDom(state.live)
      if (!pose || !body?.hipCenter) return
      const lines = ghost(pose, body.hipCenter, Math.max(body.L, 0.05), state.live)
      const aspect = frame.aspect || r.w / Math.max(1, r.h)
      r.outline(lines.map((line) => ({ ...line, a: toIso(line.a, aspect), b: toIso(line.b, aspect) })))
      const progress = Math.min(1, state.holdMs / pose.holdMs)
      r.ring(toIso(body.hipCenter, aspect), 0.08, progress, {
        color: state.live?.matched ? '#3dd6c6' : '#ffb020',
      })
    },
    hud(state) {
      const pose = state.poses[state.index]
      const card: SlotHud = {
        label: pose?.title ?? 'Pose',
        primary: `${Math.round(state.holdMs / 100) / 10}s`,
        cue: state.live?.matched ? 'Hold still' : 'Match the outline',
        detail: `${state.posesHeld}/${state.poses.length}`,
        color: '#3dd6c6',
      }
      return [card]
    },
    phase(state) {
      const last = state.index >= state.poses.length - 1
      const pose = state.poses[state.index]
      if (last && pose && state.holdMs >= pose.holdMs) return 'complete'
      return 'playing'
    },
    result(state) {
      const avg = state.matchFrames > 0 ? state.matchSum / state.matchFrames : 0
      const avgMatch = Math.max(0, Math.min(1, avg))
      if (flow) {
        return {
          score: {
            kind: 'flow',
            posesHeld: state.posesHeld,
            posesTotal: state.poses.length,
            holdMs: Math.round(state.bestHoldMs),
            avgMatch,
            minutes: Math.round((state.bestHoldMs / 60_000) * 100) / 100,
          },
        }
      }
      return {
        score: {
          kind: 'hold',
          bestHoldMs: Math.round(state.bestHoldMs),
          avgAccuracy: avgMatch,
        },
      }
    },
  }
}

export function isYogaKey(key: string): boolean {
  if (key === 'flow:sunrise-stretch' || key === 'flow:little-tree') return true
  if (!key.startsWith('pose:')) return false
  return key.slice(5) in YOGA_LIBRARY
}

/** Exposed for tests that step a pose without the runtime. */
export function yogaFrame(tMs: number, dtMs: number, pose: FrameInput['bodies'][number]): FrameInput {
  return { tMs, dtMs, aspect: 16 / 9, bodies: [pose] }
}
