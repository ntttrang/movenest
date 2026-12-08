import type { ActivityKey } from '@movenest/shared'
import type { ActivityDefinition } from '../../engine/activity'
import { mulberry32 } from '../../engine/rng'
import { toIso } from '../../render/renderer'
import type { FrameInput, Slot } from '../../engine/types'
import {
  createMotionEnergyState,
  updateMotionEnergy,
  type MotionEnergyState,
} from '../../motion/motionEnergy'
import { pointsScore } from '../party/kit/scoring'

const KEY = 'game:statue-stop' as ActivityKey
const GRACE_MS = 400

export interface StatueCfg {
  durationMs?: number
}

interface Beat {
  tMs: number
  looking: boolean
}

interface State {
  startedAt: number
  durationMs: number
  nowMs: number
  beats: Beat[]
  looking: boolean
  musicOn: boolean
  lookStartMs: number
  caughtThisLook: [boolean, boolean]
  caught: [number, number]
  points: [number, number]
  energy: [MotionEnergyState, MotionEnergyState]
  names: [string, string]
  colors: [string, string]
  slots: Slot[]
}

/** Seeded Tock turn cycle: dance, then look. Music is on exactly when Tock faces away. */
export function tockBeats(seed: number, durationMs: number): Beat[] {
  const rng = mulberry32(seed >>> 0)
  const beats: Beat[] = [{ tMs: 0, looking: false }]
  let t = 0
  let looking = false
  while (t < durationMs) {
    const dance = 2800 + Math.floor(rng() * 900)
    const look = 1800 + Math.floor(rng() * 700)
    t += looking ? look : dance
    looking = !looking
    if (t < durationMs) beats.push({ tMs: t, looking })
  }
  return beats
}

function beatAt(beats: readonly Beat[], t: number): Beat {
  let current = beats[0]!
  for (const beat of beats) {
    if (beat.tMs <= t) current = beat
    else break
  }
  return current
}

function poseOf(frame: FrameInput, slot: Slot) {
  const body = frame.bodies[slot]
  if (!body) return null
  return body.joints.map((j) => ({ x: j.x, y: j.y, visibility: j.v }))
}

export const statueStop: ActivityDefinition<State, StatueCfg> = {
  key: KEY,
  framing: 'full-body',
  players: { min: 1, max: 2 },
  durationMs: 30_000,
  rules: {
    title: 'Statue Stop',
    rule: 'Dance while the music plays. Freeze when Tock spins around.',
    demo: 'freeze',
  },
  init(ctx) {
    const durationMs = ctx.config?.durationMs ?? 30_000
    return {
      startedAt: ctx.nowMs,
      durationMs,
      nowMs: ctx.nowMs,
      beats: tockBeats(ctx.seed, durationMs),
      looking: false,
      musicOn: true,
      lookStartMs: 0,
      caughtThisLook: [false, false],
      caught: [0, 0],
      points: [0, 0],
      energy: [createMotionEnergyState(), createMotionEnergyState()],
      names: [ctx.slots[0]?.name ?? 'Kip', ctx.slots[1]?.name ?? 'Pia'],
      colors: [ctx.slots[0]?.color ?? '#3dd6c6', ctx.slots[1]?.color ?? '#ff8c5a'],
      slots: ctx.slots.map((s) => s.slot),
    }
  },
  step(state, frame, ctx) {
    const t = frame.tMs - state.startedAt
    const beat = beatAt(state.beats, t)
    const looking = beat.looking
    // Music and the visual turn flip in the same step.
    const musicOn = !looking
    const flippedOn = looking && !state.looking
    const lookStartMs = flippedOn ? t : state.lookStartMs
    const caughtThisLook: [boolean, boolean] = flippedOn ? [false, false] : [...state.caughtThisLook]
    const caught: [number, number] = [...state.caught]
    const points: [number, number] = [...state.points]
    const energy: [MotionEnergyState, MotionEnergyState] = [state.energy[0], state.energy[1]]

    if (flippedOn) {
      ctx.emit({ type: 'cue', slot: 0, cue: 'Freeze!', speak: true })
      ctx.emit({ type: 'sfx', sound: 'hold' })
    }

    for (const slot of state.slots) {
      const pose = poseOf(frame, slot)
      const body = frame.bodies[slot]
      const updated = updateMotionEnergy(energy[slot], pose, body?.L ?? 0.25, frame.tMs)
      energy[slot] = updated.state
      const pastGrace = looking && t - lookStartMs > GRACE_MS
      if (pastGrace && !updated.output.frozen && !caughtThisLook[slot]) {
        caughtThisLook[slot] = true
        caught[slot] += 1
        points[slot] = Math.max(0, points[slot] - 5)
        ctx.emit({ type: 'point', slot, delta: -5 })
        ctx.emit({ type: 'sfx', sound: 'hit' })
      } else if (!looking && updated.output.dancing) {
        points[slot] += 1
      } else if (looking && updated.output.frozen && pastGrace) {
        points[slot] += 1
      }
    }

    return {
      ...state,
      nowMs: frame.tMs,
      looking,
      musicOn,
      lookStartMs,
      caughtThisLook,
      caught,
      points,
      energy,
    }
  },
  draw(state, frame, r) {
    const aspect = frame.aspect
    r.sprite(state.looking ? 'tock-back' : 'tock', toIso({ x: 0.5, y: 0.22 }, aspect), { scale: 2 })
    r.text(state.musicOn ? 'Dance!' : 'Freeze!', toIso({ x: 0.5, y: 0.42 }, aspect), {
      size: 36,
      color: state.musicOn ? '#3dd6c6' : '#ff6b7a',
    })
    if (state.looking) {
      r.text('Tock is looking', toIso({ x: 0.5, y: 0.9 }, aspect), { size: 18, color: '#ffd0d4' })
    }
  },
  hud(state) {
    return state.slots.map((slot) => ({
      label: state.names[slot] ?? 'Kip',
      primary: `${state.points[slot]} pts`,
      cue: state.looking ? 'Freeze!' : 'Dance!',
      detail: state.caught[slot] ? `Caught ${state.caught[slot]}` : state.musicOn ? 'Music on' : 'Music off',
      color: state.colors[slot] ?? '#3dd6c6',
    }))
  },
  phase(state) {
    return state.nowMs - state.startedAt >= state.durationMs ? 'complete' : 'playing'
  },
  result(state, slot) {
    return {
      score: pointsScore(state.points[slot] ?? 0, Math.max(0, (state.points[slot] ?? 0)), state.caught[slot] ?? 0),
    }
  },
}

export function statueView(state: State): { looking: boolean; musicOn: boolean; caught: [number, number] } {
  return { looking: state.looking, musicOn: state.musicOn, caught: state.caught }
}
