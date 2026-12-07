import { ACTIVITY_CATALOG, type ActivityKey } from '@movenest/shared'
import type { ActivityDefinition } from '../../engine/activity'
import { createStillnessState, updateStillness } from '../../motion/stillness'
import { toIso } from '../../render/renderer'
import type { StillnessState } from '../../motion/stillness'

const PHASES = ['Inhale', 'Hold', 'Exhale', 'Hold'] as const
const SCAN = ['Feet', 'Legs', 'Belly', 'Chest', 'Shoulders', 'Face'] as const

export interface BreathConfig {
  durationMs?: number
  kids?: boolean
  reducedMotion?: boolean
}

interface BreathState {
  startedAt: number
  elapsed: number
  phaseMs: number
  kids: boolean
  reduced: boolean
  durationMs: number
  scan: boolean
  stillMs: number
  frames: number
  still: StillnessState
  lastT: number
}

function kidsFromPage(): boolean {
  if (typeof location === 'undefined') return false
  return new URLSearchParams(location.search).get('breath') === 'kids'
}

function reducedFromPage(): boolean {
  if (typeof matchMedia !== 'function') return false
  return matchMedia('(prefers-reduced-motion: reduce)').matches
}

function paint(id: string, text: string): void {
  if (typeof document === 'undefined') return
  const stage = document.getElementById('stage')
  if (!stage) return
  let el = document.getElementById(id)
  if (!el) {
    el = document.createElement('p')
    el.id = id
    el.className = 'minigame-chip'
    stage.appendChild(el)
  }
  el.textContent = text
}

export function breathDefinition(
  key: ActivityKey,
): ActivityDefinition<BreathState, BreathConfig | undefined> {
  const scan = key === 'flow:starlight-rest'
  const catalogMin = ACTIVITY_CATALOG[key]?.minutes ?? (scan ? 6 : 4)
  return {
    key,
    framing: 'upper-body',
    players: { min: 1, max: 1 },
    durationMs: catalogMin * 60_000,
    rules: {
      title: ACTIVITY_CATALOG[key]?.title ?? 'Breath',
      rule: scan
        ? "Rest. The scan moves on even when the camera sees nobody."
        : 'Box breath. Kids pace is 3-3-3-3. No pose required.',
      demo: 'breath',
    },
    init(ctx) {
      const kids = ctx.config?.kids ?? kidsFromPage()
      return {
        startedAt: ctx.nowMs,
        elapsed: 0,
        phaseMs: kids ? 3_000 : 4_000,
        kids,
        reduced: ctx.config?.reducedMotion ?? reducedFromPage(),
        durationMs: ctx.config?.durationMs ?? catalogMin * 60_000,
        scan,
        stillMs: 0,
        frames: 0,
        still: createStillnessState(),
        lastT: -1,
      }
    },
    step(state, frame) {
      const elapsed = Math.max(0, frame.tMs - state.startedAt)
      const body = frame.bodies[0]
      let still = state.still
      let stillMs = state.stillMs
      if (body) {
        const landmarks = body.raw.map((j) => ({ x: j.x, y: j.y, visibility: j.v }))
        const update = updateStillness(still, landmarks, body.L || 0.25, frame.tMs, { beginner: true })
        still = update.state
        if (update.output.still && !update.output.moving) {
          const dt = state.lastT >= 0 ? Math.max(0, frame.tMs - state.lastT) : 0
          stillMs += dt
        }
      }
      return { ...state, elapsed, still, stillMs, frames: state.frames + 1, lastT: frame.tMs }
    },
    draw(state, frame, r) {
      const aspect = frame.aspect || 1
      const phase = Math.floor(state.elapsed / state.phaseMs) % PHASES.length
      const within = (state.elapsed % state.phaseMs) / state.phaseMs
      const wax =
        PHASES[phase] === 'Inhale' ? within : PHASES[phase] === 'Exhale' ? 1 - within : phase === 1 ? 1 : 0
      const radius = state.reduced ? 0.08 : 0.05 + wax * 0.1
      r.ring(toIso({ x: 0.5, y: 0.42 }, aspect), radius, state.reduced ? 1 : wax, { color: '#d6c6ff' })
      const label = state.scan
        ? SCAN[Math.min(SCAN.length - 1, Math.floor(state.elapsed / (state.durationMs / SCAN.length)))] ?? 'Rest'
        : `${PHASES[phase]} · ${state.kids ? '3s' : '4s'}`
      r.text(state.reduced ? label : `Moon · ${label}`, toIso({ x: 0.5, y: 0.72 }, aspect), {
        size: 22,
        color: '#efe9ff',
      })
      paint(state.scan ? 'starlight-scan' : 'moon-phase', label)
    },
    hud(state) {
      const phase = Math.floor(state.elapsed / state.phaseMs) % PHASES.length
      return [
        {
          label: scan ? 'Starlight Rest' : 'Moon Breath',
          primary: `${(state.elapsed / 1000).toFixed(1)}s`,
          cue: state.scan ? (SCAN[Math.min(SCAN.length - 1, Math.floor((state.elapsed / state.durationMs) * SCAN.length))] ?? 'Rest') : PHASES[phase]!,
          detail: state.kids ? 'Kids pace' : 'Box 4-4-4-4',
          color: '#d6c6ff',
        },
      ]
    },
    phase(state) {
      return state.elapsed >= state.durationMs ? 'complete' : 'playing'
    },
    result(state) {
      const cycles = Math.floor(state.elapsed / (state.phaseMs * PHASES.length))
      const quiet = state.frames > 0 ? state.stillMs / Math.max(state.elapsed, 1) : 0
      return {
        score: {
          kind: 'flow',
          posesHeld: state.scan ? Math.min(SCAN.length, Math.floor(state.elapsed / (state.durationMs / SCAN.length))) : cycles,
          posesTotal: state.scan ? SCAN.length : Math.max(1, Math.round(state.durationMs / (state.phaseMs * PHASES.length))),
          holdMs: Math.round(state.stillMs),
          avgMatch: Math.max(0, Math.min(1, quiet)),
          minutes: Math.round((state.elapsed / 60_000) * 1000) / 1000,
        },
      }
    },
  }
}
