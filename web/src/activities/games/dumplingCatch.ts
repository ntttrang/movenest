import type { ActivityKey } from '@movenest/shared'
import type { ActivityDefinition, ActivityEvent, InitCtx, StepCtx } from '../../engine/activity'
import { toIso } from '../../render/renderer'
import type { FrameInput, Slot } from '../../engine/types'
import { handsSpan } from '../../motion/handsSpan'
import { crossesBasket, rememberBasket, type BasketMemory } from '../party/kit/basket'
import { buildSchedule, laneX, type ScheduledDrop } from '../party/kit/schedule'
import { pointsScore } from '../party/kit/scoring'
import { loadDumplingArt, peekDumplingArt, peekDumplingAssets, type DumplingArt } from './dumpling/art'
import {
  basketScale,
  createFx,
  fxDraw,
  fxStep,
  type DumplingFx,
} from './dumpling/fx'
import { drawHowToCard, practiceHint } from './dumpling/howTo'
import { drawComboStar, drawScorePill, drawTimerBadge } from '../../render/hud'

const KEY = 'game:dumpling-catch' as ActivityKey
const Y0 = -0.18
const VY = 0.48

export interface DumplingCfg {
  durationMs?: number
  count?: number
  badRatio?: number
  goldRatio?: number
}

interface Item {
  id: number
  slot: Slot
  kind: ScheduledDrop['kind']
  localX: number
  x: number
  y: number
  prevY: number | null
  resolved: boolean
  rot: number
}

interface SmoothBasket {
  x: number
  y: number
  w: number
  tilt: number
  valid: boolean
}

interface State {
  startedAt: number
  durationMs: number
  schedule: ScheduledDrop[]
  playSchedule: ScheduledDrop[]
  items: Item[]
  spawned: Record<string, boolean>
  points: [number, number]
  hits: [number, number]
  misses: [number, number]
  baskets: [BasketMemory | null, BasketMemory | null]
  smooth: [SmoothBasket | null, SmoothBasket | null]
  names: [string, string]
  colors: [string, string]
  nowMs: number
  slots: Slot[]
  combo: [number, number]
  fx: DumplingFx
  practiceDone: boolean
  hint: string
  seed: number
  count: number
  badRatio: number
  goldRatio: number
  bootedPlay: boolean
}

function spawnKey(slot: number, id: number): string {
  return `${slot}:${id}`
}

function poseOf(frame: FrameInput, slot: Slot) {
  const body = frame.bodies[slot]
  if (!body) return null
  return body.joints.map((j) => ({ x: j.x, y: j.y, visibility: j.v }))
}

function springToward(cur: number, target: number, dtMs: number, tau = 60): number {
  const a = 1 - Math.exp(-dtMs / Math.max(1, tau))
  return cur + (target - cur) * a
}

let artPromise: Promise<DumplingArt | null> | null = null

export const dumplingCatch: ActivityDefinition<State, DumplingCfg> = {
  key: KEY,
  framing: 'hips-up',
  players: { min: 1, max: 2 },
  durationMs: 30_000,
  intro: { durationMs: 4000 },
  practice: { timeoutMs: 10_000 },
  rules: {
    title: 'Dumpling Catch',
    rule: 'Hold a steamer basket between your hands. Catch dumplings, dodge chilies.',
    demo: 'catch',
  },
  assets: async () => {
    if (!artPromise) {
      artPromise = loadDumplingArt(
        typeof devicePixelRatio === 'number' ? devicePixelRatio : 1,
      ).then(
        (art) => art,
        () => {
          artPromise = null
          return null
        },
      )
    }
    // Null art → procedural r.sprite fallback; never block launch on asset failure.
    await artPromise
  },
  init(ctx: InitCtx<DumplingCfg>): State {
    const durationMs = ctx.config?.durationMs ?? 30_000
    const count = ctx.config?.count ?? 8
    const badRatio = ctx.config?.badRatio ?? 0.25
    const goldRatio = ctx.config?.goldRatio ?? 0.1
    const playSchedule = buildSchedule(ctx.seed, {
      durationMs,
      count,
      badRatio,
      goldRatio,
    })
    return {
      startedAt: ctx.nowMs,
      durationMs,
      schedule: playSchedule,
      playSchedule,
      items: [],
      spawned: {},
      points: [0, 0],
      hits: [0, 0],
      misses: [0, 0],
      baskets: [null, null],
      smooth: [null, null],
      names: [ctx.slots[0]?.name ?? 'Kip', ctx.slots[1]?.name ?? 'Pia'],
      colors: [ctx.slots[0]?.color ?? '#3dd6c6', ctx.slots[1]?.color ?? '#ff8c5a'],
      nowMs: ctx.nowMs,
      slots: ctx.slots.map((s) => s.slot),
      combo: [0, 0],
      fx: createFx(ctx.nowMs),
      practiceDone: false,
      hint: 'Show both hands',
      seed: ctx.seed,
      count,
      badRatio,
      goldRatio,
      bootedPlay: false,
    }
  },
  step(state: State, frame: FrameInput, ctx: StepCtx): State {
    const isPractice = frame.runtimePhase === 'practice'
    let cur = state

    if (isPractice && cur.schedule === cur.playSchedule) {
      cur = {
        ...cur,
        schedule: [{ id: 0, tMs: 400, localX: 0.5, kind: 'good' }],
        items: [],
        spawned: {},
        points: [0, 0],
        hits: [0, 0],
        misses: [0, 0],
        combo: [0, 0],
        startedAt: frame.tMs,
      }
    }

    if (
      !isPractice &&
      !cur.bootedPlay &&
      (cur.practiceDone || frame.runtimePhase === 'playing')
    ) {
      cur = {
        ...cur,
        schedule: cur.playSchedule,
        items: [],
        spawned: {},
        points: [0, 0],
        hits: [0, 0],
        misses: [0, 0],
        combo: [0, 0],
        startedAt: frame.tMs,
        bootedPlay: true,
        fx: createFx(frame.tMs),
      }
    }

    const t = frame.tMs - cur.startedAt
    const items = cur.items.map((item) => ({ ...item }))
    const spawned = { ...cur.spawned }
    const points: [number, number] = [...cur.points]
    const hits: [number, number] = [...cur.hits]
    const misses: [number, number] = [...cur.misses]
    const baskets: [BasketMemory | null, BasketMemory | null] = [...cur.baskets]
    const smooth: [SmoothBasket | null, SmoothBasket | null] = [
      cur.smooth[0] ? { ...cur.smooth[0] } : null,
      cur.smooth[1] ? { ...cur.smooth[1] } : null,
    ]
    const combo: [number, number] = [...cur.combo]
    const pending: ActivityEvent[] = []
    const slots: Slot[] = cur.slots.length ? cur.slots : [0]
    let hint = cur.hint
    let practiceDone = cur.practiceDone

    for (const slot of slots) {
      const pose = poseOf(frame, slot)
      const body = frame.bodies[slot]
      const span = pose && body ? handsSpan(pose, body.L) : null
      const handsVisible = !!(
        pose &&
        (pose[15]?.visibility ?? 0) >= 0.5 &&
        (pose[16]?.visibility ?? 0) >= 0.5
      )
      const tooWide = !!(span && body && !span.valid && handsVisible)
      baskets[slot] = rememberBasket(
        baskets[slot],
        span
          ? { centerX: span.center.x, topY: span.topY, width: span.width, valid: span.valid }
          : null,
        frame.tMs,
      )
      if (span) {
        const prev = smooth[slot]
        const tiltSrc =
          pose && pose[15] && pose[16]
            ? Math.max(-0.26, Math.min(0.26, pose[15].y - pose[16].y))
            : 0
        smooth[slot] = {
          x: prev ? springToward(prev.x, span.center.x, frame.dtMs) : span.center.x,
          y: prev ? springToward(prev.y, span.topY, frame.dtMs) : span.topY,
          w: span.width,
          tilt: prev ? springToward(prev.tilt, tiltSrc, frame.dtMs, 80) : tiltSrc,
          valid: span.valid,
        }
      }
      if (slot === 0) {
        hint = practiceHint({ handsVisible, spanValid: !!span?.valid, tooWide })
      }
    }

    const fallSpeed = isPractice ? VY * 0.45 : VY

    for (const drop of cur.schedule) {
      if (t < drop.tMs) continue
      for (const slot of slots) {
        const key = spawnKey(slot, drop.id)
        if (spawned[key]) continue
        spawned[key] = true
        const age = (t - drop.tMs) / 1000
        items.push({
          id: drop.id,
          slot,
          kind: drop.kind,
          localX: drop.localX,
          x: laneX(slot, drop.localX),
          y: Y0 + fallSpeed * age,
          prevY: null,
          resolved: false,
          rot: (drop.id % 2 === 0 ? 1 : -1) * 0.12,
        })
        pending.push({
          type: 'fx',
          kind: 'spawn',
          slot,
          at: { x: laneX(slot, drop.localX), y: Y0 },
        })
      }
    }

    for (const item of items) {
      if (item.resolved) continue
      const dropT = cur.schedule.find((d) => d.id === item.id)?.tMs ?? 0
      const age = Math.max(0, (t - dropT) / 1000)
      item.prevY = item.y
      item.y = Y0 + fallSpeed * age
      item.rot = Math.sin(age * 3) * 0.17
      const basket = baskets[item.slot]
      if (crossesBasket(item.prevY, item.y, item.x, basket)) {
        item.resolved = true
        if (item.kind === 'good' || item.kind === 'gold') {
          const delta = item.kind === 'gold' ? 30 : 10
          points[item.slot] += delta
          hits[item.slot] += 1
          combo[item.slot] += 1
          pending.push({
            type: 'point',
            slot: item.slot,
            delta,
            at: { x: item.x, y: item.y },
          })
          pending.push({
            type: 'fx',
            kind: item.kind === 'gold' ? 'gold' : 'catch',
            slot: item.slot,
            at: { x: item.x, y: item.y },
            delta,
            combo: combo[item.slot],
          })
          pending.push({
            type: 'sfx',
            sound: item.kind === 'gold' ? 'sparkle' : 'pop',
            rate: 1 + Math.min(0.4, (combo[item.slot] - 1) * 0.06),
          })
          if (isPractice && !practiceDone) {
            practiceDone = true
            pending.push({ type: 'practice-done' })
          }
        } else {
          points[item.slot] = Math.max(0, points[item.slot] - 5)
          misses[item.slot] += 1
          combo[item.slot] = 0
          pending.push({ type: 'point', slot: item.slot, delta: -5 })
          pending.push({
            type: 'fx',
            kind: 'chili',
            slot: item.slot,
            at: { x: item.x, y: item.y },
          })
          pending.push({ type: 'sfx', sound: 'hiss' })
        }
      } else if (item.y > 1.12) {
        item.resolved = true
        if (item.kind === 'good' || item.kind === 'gold') {
          misses[item.slot] += 1
          combo[item.slot] = 0
          pending.push({
            type: 'fx',
            kind: 'miss',
            slot: item.slot,
            at: { x: item.x, y: 0.92 },
          })
          pending.push({ type: 'sfx', sound: 'plop' })
        }
      }
    }

    for (const e of pending) ctx.emit(e)
    const fx = fxStep(cur.fx, pending, frame.dtMs, ctx.rng)

    return {
      ...cur,
      items,
      spawned,
      points,
      hits,
      misses,
      baskets,
      smooth,
      combo,
      fx,
      nowMs: frame.tMs,
      hint,
      practiceDone,
    }
  },
  draw(state, frame, r) {
    const aspect = frame.aspect
    const art = peekDumplingArt()
    const isPractice = frame.runtimePhase === 'practice'

    if (art && r.image) {
      r.image(art['bg-frame'], toIso({ x: 0.5, y: 0.5 }, aspect), {
        scale: 1,
        w: r.w,
        h: r.h,
      })
    } else {
      const ctx2 = r.ctx
      ctx2.save()
      ctx2.fillStyle = 'rgba(29,24,56,0.55)'
      ctx2.fillRect(0, 0, r.w, r.h)
      ctx2.restore()
    }

    const baoId =
      state.fx.baoMood === 'cheer'
        ? 'bao-cheer'
        : state.fx.baoMood === 'oops'
          ? 'bao-oops'
          : state.fx.baoMood === 'throw'
            ? 'bao-throw'
            : 'bao-idle'
    if (art && r.image) {
      r.image(art[baoId], toIso({ x: 0.5, y: 0.1 }, aspect), { scale: 1.15 })
    } else {
      r.sprite('bao', toIso({ x: 0.5, y: 0.08 }, aspect), { scale: 1.4 })
    }

    for (const item of state.items) {
      if (item.resolved) continue
      const near =
        state.smooth[item.slot] &&
        Math.abs(item.y - state.smooth[item.slot]!.y) < 0.12 &&
        Math.abs(item.x - state.smooth[item.slot]!.x) < 0.15
      const sprite =
        item.kind === 'gold'
          ? 'dumpling-gold'
          : item.kind === 'bad'
            ? near
              ? 'chili-angry'
              : 'chili'
            : near
              ? 'dumpling-surprised'
              : 'dumpling'
      r.ring(toIso({ x: item.x, y: 0.9 }, aspect), 0.02, 1, {
        color: 'rgba(255,255,255,0.25)',
        width: 2,
      })
      // Baked lighting breaks if sprites spin freely — keep a soft wobble.
      const rot = Math.max(-0.3, Math.min(0.3, item.rot))
      if (art && r.image) {
        r.image(art[sprite as keyof DumplingArt], toIso({ x: item.x, y: item.y }, aspect), {
          scale: item.kind === 'gold' ? 0.95 : 0.85,
          rot,
        })
      } else {
        r.sprite(item.kind === 'bad' ? 'chili' : 'dumpling', toIso({ x: item.x, y: item.y }, aspect), {
          scale: 0.9,
          rot,
        })
      }
    }

    const sq = basketScale(state.fx)
    for (const slot of [0, 1] as const) {
      const b = state.smooth[slot] ?? null
      const raw = state.baskets[slot]
      if (!b && !raw) continue
      const x = b?.x ?? raw!.centerX
      const y = b?.y ?? raw!.topY
      const valid = b?.valid ?? true
      const tilt = b?.tilt ?? 0
      const alpha = valid ? 1 : 0.45
      const assets = peekDumplingAssets()
      if (assets?.particles.has('circle') && r.image) {
        r.image(assets.particles.bitmap('circle'), toIso({ x, y: y + 0.02 }, aspect), {
          scale: 1.35,
          alpha: 0.28 * alpha,
        })
      }
      if (art && r.image) {
        const id = state.fx.basketSquash > 0 ? 'basket-squash' : 'basket-idle'
        r.image(art[id], toIso({ x, y }, aspect), {
          scale: 1.05,
          rot: tilt,
          alpha,
          sx: sq.sx,
          sy: sq.sy,
        })
      } else {
        r.sprite('basket', toIso({ x, y }, aspect), { scale: 1.1, rot: tilt, alpha })
      }
      if (state.combo[slot] >= 2) {
        r.text(`×${state.combo[slot]}`, toIso({ x: x + 0.08, y: y - 0.05 }, aspect), {
          size: 22,
          color: state.combo[slot] >= 5 ? '#ffc857' : state.colors[slot],
        })
      }
      const body = frame.bodies[slot]
      if (body && art && r.image) {
        const lw = body.joints[15]
        const rw = body.joints[16]
        const mitt = slot === 0 ? art['mitt-kip'] : art['mitt-pia']
        if (lw) r.image(mitt, toIso(lw, aspect), { scale: 0.55 })
        if (rw) r.image(mitt, toIso(rw, aspect), { scale: 0.55 })
      }
    }

    fxDraw(state.fx, r, art, aspect)

    if (isPractice && !state.practiceDone) {
      r.text(state.hint, toIso({ x: 0.5, y: 0.88 }, aspect), { size: 22, color: '#ffc857' })
    }
  },
  drawIntro(r, tMs, aspect) {
    drawHowToCard(r, tMs, aspect)
  },
  drawOverlay(state, frame, r) {
    if (frame.runtimePhase === 'practice' || frame.runtimePhase === 'intro') return
    const aspect = frame.aspect
    const assets = peekDumplingAssets()
    const ui = assets?.ui ?? null
    const font = assets?.fontFamily
    for (const slot of state.slots) {
      const x = slot === 0 ? 0.14 : 0.86
      const label = `${state.names[slot] ?? (slot === 0 ? 'P1' : 'P2')}  ${state.points[slot]}`
      drawScorePill(r, ui, toIso({ x, y: 0.08 }, aspect), label, {
        color: '#ffffff',
        fontFamily: font,
        width: 230,
      })
      if (slot === 0) {
        drawComboStar(r, ui, toIso({ x: x + 0.14, y: 0.08 }, aspect), state.combo[slot], {
          fontFamily: font,
        })
      }
    }
    const left = Math.max(0, state.durationMs - (state.nowMs - state.startedAt))
    drawTimerBadge(r, ui, toIso({ x: 0.5, y: 0.92 }, aspect), Math.ceil(left / 1000), {
      warn: left < 5000,
      fontFamily: font,
    })
  },
  hud(state) {
    return state.slots.map((slot) => ({
      label: state.names[slot] ?? (slot === 0 ? 'Kip' : 'Pia'),
      primary: `${state.points[slot]} pts`,
      cue: !state.bootedPlay && !state.practiceDone
        ? state.hint
        : state.hits[slot]
          ? 'Nice catch'
          : 'Hands together',
      detail: `${state.hits[slot]} caught · ${state.misses[slot]} missed`,
      color: state.colors[slot] ?? '#3dd6c6',
    }))
  },
  phase(state) {
    return state.nowMs - state.startedAt >= state.durationMs ? 'complete' : 'playing'
  },
  result(state, slot) {
    return {
      score: pointsScore(state.points[slot] ?? 0, state.hits[slot] ?? 0, state.misses[slot] ?? 0),
    }
  },
}

export function dumplingSchedule(state: State): readonly ScheduledDrop[] {
  return state.schedule
}

export function dumplingItems(state: State): readonly Item[] {
  return state.items
}

export function dumplingFx(state: State): DumplingFx {
  return state.fx
}

export function dumplingHint(state: State): string {
  return state.hint
}
