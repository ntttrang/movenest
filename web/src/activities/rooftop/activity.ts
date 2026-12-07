import type { ActivityKey } from '@movenest/shared'
import type { ActivityDefinition, SlotHud, StepCtx } from '../../engine/activity'
import { LM } from '../../engine/landmarks'
import type { BodyFrame } from '../../engine/types'
import type { RooftopView } from './scene'
import {
  aiAction,
  createRace,
  planAi,
  runnerResult,
  stepRace,
  type RaceState,
  type RunnerAction,
} from './sim'

interface RooftopActivityState {
  race: RaceState
  plans: boolean[][]
  lastT: number
  baselines: Array<{ hipY: number; noseY: number } | null>
}

let view: RooftopView | null = null
let viewLoading = false
let viewLost = false

function humanAction(body: BodyFrame | null, baseline: { hipY: number; noseY: number } | null): RunnerAction {
  if (!body || !baseline) return { jump: false, duck: false }
  const hipL = body.joints[LM.LEFT_HIP]
  const hipR = body.joints[LM.RIGHT_HIP]
  const nose = body.joints[LM.NOSE]
  const hipY = hipL && hipR ? (hipL.y + hipR.y) / 2 : null
  const jump = hipY !== null && baseline.hipY - hipY > 0.06
  const duck = !!nose && nose.y - baseline.noseY > 0.08
  return { jump, duck: duck && !jump }
}

function capture(body: BodyFrame | null): { hipY: number; noseY: number } | null {
  if (!body) return null
  const hipL = body.joints[LM.LEFT_HIP]
  const hipR = body.joints[LM.RIGHT_HIP]
  const nose = body.joints[LM.NOSE]
  if (!hipL || !hipR || !nose) return null
  return { hipY: (hipL.y + hipR.y) / 2, noseY: nose.y }
}

function goHome(): void {
  const note = document.getElementById('status')
  if (note) note.textContent = 'The 3D view lost its graphics context. Back to the rooftop door.'
  if (location.hash !== '#/') location.hash = '#/'
}

export function rooftopActivity(): ActivityDefinition<RooftopActivityState> {
  const key: ActivityKey = 'game:rooftop-rush'
  return {
    key,
    framing: 'full-body',
    players: { min: 1, max: 2, aiFill: true },
    durationMs: 60_000,
    rules: {
      title: 'Rooftop Rush',
      rule: 'Jump the hurdles and crates. Duck the fans. Grab the gems. No sprint button.',
      demo: 'rooftop',
    },
    init: (ctx) => {
      const humans = Math.max(1, Math.min(2, ctx.slots.length))
      const race = createRace(ctx.seed, 2)
      const plans = [
        humans > 0 ? race.track.map(() => true) : planAi(race.track, ctx.seed + 1, 'normal'),
        humans > 1 ? race.track.map(() => true) : planAi(race.track, ctx.seed + 9, 'normal'),
      ]
      view?.destroy()
      view = null
      viewLoading = false
      viewLost = false
      return { race, plans, lastT: -1, baselines: [null, null] }
    },
    step: (state, frame, _ctx: StepCtx) => {
      if (state.race.done || viewLost) return state
      const dt = state.lastT >= 0 ? Math.max(0, frame.tMs - state.lastT) : 16
      const baselines = state.baselines.map((b, i) => b ?? capture(frame.bodies[i] ?? null))
      const actions = [0, 1].map((i) => {
        const body = frame.bodies[i] ?? null
        if (body) return humanAction(body, baselines[i] ?? null)
        return aiAction(state.race.track, state.race.runners[i]!, state.plans[i]!)
      })
      return { ...state, baselines, lastT: frame.tMs, race: stepRace(state.race, actions, dt) }
    },
    draw: (state) => {
      if (typeof document === 'undefined' || viewLost) return
      if (!view && !viewLoading) {
        const stage = document.getElementById('stage')
        if (!stage) return
        if (!document.getElementById('rooftop-loading')) {
          const card = document.createElement('p')
          card.id = 'rooftop-loading'
          card.textContent = 'Raising the rooftops…'
          stage.appendChild(card)
        }
        viewLoading = true
        void import('./scene').then((mod) => {
          viewLoading = false
          document.getElementById('rooftop-loading')?.remove()
          if (viewLost) return
          const parent = document.getElementById('stage')
          if (!parent) return
          view = mod.mountRooftop(parent, () => {
            viewLost = true
            view?.destroy()
            view = null
            goHome()
          })
          view?.update(state.race)
        })
        return
      }
      view?.update(state.race)
    },
    hud: (state) => {
      const names = ['Kip', 'Tock']
      return state.race.runners.map((runner, i): SlotHud => ({
        label: i === 1 && !state.baselines[1] ? 'Tock' : names[i] ?? 'Runner',
        primary: runner.z >= 400 ? `${(state.race.tMs / 1000).toFixed(1)}s` : `${Math.round(runner.z)} m`,
        cue: runner.penaltyMs > 0 ? 'Stumble' : '',
        detail: `${runner.gems} gems`,
        color: i === 0 ? '#3dd6c6' : '#ff8c5a',
      }))
    },
    phase: (state) => (state.race.done ? 'complete' : 'playing'),
    result: (state, slot) => {
      if (slot === 1 && !state.baselines[1]) return null
      const result = runnerResult(state.race, slot)
      return { score: { kind: 'time', ms: Math.round(result.ms), finished: result.finished } }
    },
  }
}
