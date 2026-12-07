import type { ActivityKey } from '@movenest/shared'
import type { ActivityDefinition, SlotHud } from '../../engine/activity'
import { LM } from '../../engine/landmarks'
import type { BodyFrame, FrameInput } from '../../engine/types'
import { createJogState, updateJog, type JogState } from '../../motion/jog'
import { createLateralState, updateLateral, type LateralState } from '../../motion/lateral'
import { toIso } from '../../render/renderer'

interface Comet {
  x: number
  y: number
  alive: boolean
  shotDown: boolean
}
interface Shot {
  x: number
  y: number
}
interface CometState {
  x: number
  ammo: number
  coolMs: number
  score: number
  hits: number
  misses: number
  wave: number
  comets: Comet[]
  shots: Shot[]
  lastT: number
  jog: JogState
  lateral: LateralState
  hipY: number | null
  kneeY: [number, number] | null
  L: number
  shoulderFallback: boolean
}

const MAX_AMMO = 8
const FIRE_MS = 220
const PLAYER_Y = 0.82

function spawnWave(wave: number): Comet[] {
  const count = 4 + wave
  return Array.from({ length: count }, (_, i) => ({
    x: 0.18 + (i / Math.max(1, count - 1)) * 0.64,
    y: 0.08 + (i % 2) * 0.08,
    alive: true,
    shotDown: false,
  }))
}

function bodySample(body: BodyFrame | null) {
  if (!body) return null
  const hipL = body.joints[LM.LEFT_HIP]
  const hipR = body.joints[LM.RIGHT_HIP]
  const shL = body.joints[LM.LEFT_SHOULDER]
  const shR = body.joints[LM.RIGHT_SHOULDER]
  const kL = body.joints[LM.LEFT_KNEE]
  const kR = body.joints[LM.RIGHT_KNEE]
  const hips = hipL && hipR && hipL.v >= 0.45 && hipR.v >= 0.45
  const shoulders = shL && shR ? (shL.x + shR.x) / 2 : null
  const hipX = hips && hipL && hipR ? (hipL.x + hipR.x) / 2 : shoulders
  const shoulderY = shL && shR ? (shL.y + shR.y) / 2 : null
  const L = hips && hipL && hipR && shL && shR
    ? Math.hypot((shL.x + shR.x) / 2 - (hipL.x + hipR.x) / 2, (shL.y + shR.y) / 2 - (hipL.y + hipR.y) / 2)
    : 0.25
  return {
    x: hipX,
    shoulderY,
    kneeY: [kL && kL.v >= 0.45 ? kL.y : null, kR && kR.v >= 0.45 ? kR.y : null] as [number | null, number | null],
    kneesUsable: !!(kL && kR && kL.v >= 0.45 && kR.v >= 0.45),
    L: L > 0.05 ? L : 0.25,
    hipY: hips && hipL && hipR ? (hipL.y + hipR.y) / 2 : null,
  }
}

export function cometPatrol(): ActivityDefinition<CometState> {
  const key: ActivityKey = 'game:comet-patrol'
  return {
    key,
    framing: 'hips-up',
    players: { min: 1, max: 1 },
    durationMs: 90_000,
    rules: {
      title: 'Comet Patrol',
      rule: 'Step side to side to aim. The ship fires on its own. Jog to recharge.',
      demo: 'comet',
    },
    init: () => ({
      x: 0.5,
      ammo: 0,
      coolMs: 0,
      score: 0,
      hits: 0,
      misses: 0,
      wave: 1,
      comets: spawnWave(1),
      shots: [],
      lastT: -1,
      jog: createJogState(),
      lateral: createLateralState(null),
      hipY: null,
      kneeY: null,
      L: 0.25,
      shoulderFallback: false,
    }),
    step: (state, frame) => stepComet(state, frame),
    draw: (state, frame, r) => {
      const ship = toIso({ x: state.x, y: PLAYER_Y }, frame.aspect || 1)
      r.sprite('comet', ship, { scale: 0.7 })
      for (const comet of state.comets) {
        if (!comet.alive) continue
        r.sprite('ufo', toIso({ x: comet.x, y: comet.y }, frame.aspect || 1), { scale: 0.55 })
      }
      for (const shot of state.shots) {
        r.ring(toIso({ x: shot.x, y: shot.y }, frame.aspect || 1), 6, 1, { color: '#ffe08a', width: 2 })
      }
      paintBattery(state.ammo)
    },
    hud: (state) => [
      hud(state),
    ],
    phase: () => 'playing',
    result: (state) => ({
      score: { kind: 'points', points: state.score, hits: state.hits, misses: state.misses },
    }),
  }
}

function hud(state: CometState): SlotHud {
  return {
    label: 'Comet Patrol',
    primary: `${state.score}`,
    cue: state.ammo <= 0 ? 'Jog to recharge!' : state.shoulderFallback ? 'Counting from shoulders' : '',
    detail: `Wave ${state.wave} · ammo ${state.ammo}`,
    color: '#3dd6c6',
  }
}

export function stepComet(state: CometState, frame: FrameInput): CometState {
  const dt = state.lastT >= 0 ? Math.max(0, frame.tMs - state.lastT) : 16
  const sec = dt / 1000
  let next: CometState = { ...state, lastT: frame.tMs, coolMs: Math.max(0, state.coolMs - dt) }
  const sample = bodySample(frame.bodies[0] ?? null)
  if (sample) {
    if (next.hipY === null && sample.hipY !== null) next.hipY = sample.hipY
    if (!next.kneeY && sample.kneesUsable && sample.kneeY[0] !== null && sample.kneeY[1] !== null) {
      next.kneeY = [sample.kneeY[0], sample.kneeY[1]]
    }
    next.L = sample.L
    const lateral = updateLateral(next.lateral, sample.x, { aspect: frame.aspect || 16 / 9 })
    next.lateral = lateral.state
    if (sample.x !== null) next.x = Math.min(0.92, Math.max(0.08, sample.x))
    const jog = updateJog(
      next.jog,
      {
        kneeY: sample.kneeY,
        kneeYRest: next.kneeY,
        shoulderY: sample.shoulderY,
        L0: next.L,
        kneesUsable: sample.kneesUsable,
      },
      frame.tMs,
    )
    next.jog = jog.state
    next.shoulderFallback = jog.output.source === 'shoulder'
    if (jog.output.step) next.ammo = Math.min(MAX_AMMO, next.ammo + 1)
  }
  if (next.ammo > 0 && next.coolMs <= 0) {
    next.shots = [...next.shots, { x: next.x, y: PLAYER_Y - 0.04 }]
    next.ammo -= 1
    next.coolMs = FIRE_MS
  }
  next.shots = next.shots
    .map((shot) => ({ ...shot, y: shot.y - sec * 1.4 }))
    .filter((shot) => shot.y > -0.05)
  let hits = next.hits
  let score = next.score
  const comets = next.comets.map((comet) => ({ ...comet }))
  for (const comet of comets) {
    if (!comet.alive) continue
    comet.y += sec * 0.05
    for (const shot of next.shots) {
      if (!comet.alive) break
      if (Math.hypot(shot.x - comet.x, shot.y - comet.y) < 0.06) {
        comet.alive = false
        comet.shotDown = true
        hits += 1
        score += 10
        shot.y = -1
      }
    }
  }
  let misses = next.misses
  for (const comet of comets) {
    if (comet.alive && comet.y >= PLAYER_Y) {
      comet.alive = false
      if (Math.abs(comet.x - next.x) < 0.08) misses += 1
    }
  }
  next.shots = next.shots.filter((shot) => shot.y > -0.05)
  let wave = next.wave
  let field = comets
  if (field.length > 0 && field.every((comet) => comet.shotDown)) {
    wave += 1
    field = spawnWave(wave)
  }
  return { ...next, comets: field, hits, score, misses, wave }
}

function paintBattery(ammo: number): void {
  if (typeof document === 'undefined') return
  const stage = document.getElementById('stage')
  if (!stage) return
  let el = document.getElementById('comet-battery')
  if (!el) {
    el = document.createElement('p')
    el.id = 'comet-battery'
    stage.appendChild(el)
  }
  el.textContent = ammo <= 0 ? 'Jog to recharge!' : `Battery ${ammo}/${MAX_AMMO}`
}
