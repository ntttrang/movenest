import type { LandmarkLike } from '../logic/angles'
import {
  createCalibration,
  finalizeBaseline,
  pushCalibrationSample,
  type CalibrationState,
} from '../engine/calibration'
import { buildBodyFrame, toJoints } from '../engine/body'
import type { Baseline, FramingRequirement, SlotInfo } from '../engine/types'
import { checkFraming, type FramingResult } from '../motion/framing'
import {
  createStillnessState,
  updateStillness,
  type StillnessState,
} from '../motion/stillness'
import { isHandRaised } from './raiseHand'
import { hasAcceptedPrivacy } from './privacy'

export const READY_SKIP_MS = 2 * 60 * 1000
export const CALIBRATION_STILL_MS = 1000
export const CALIBRATION_MIN_SAMPLES = 8

export type ReadyPhase =
  | 'privacy'
  | 'framing'
  | 'calibrating'
  | 'raise-hand'
  | 'lobby'
  | 'done'

export interface FamilyPlayerOpt {
  id: string
  name: string
}

export interface ReadyCheckConfig {
  framing: FramingRequirement
  playersNeeded: 1 | 2
  /** Relax bbox a bit for small rooms / beginner. */
  beginner?: boolean
  familyPlayers?: FamilyPlayerOpt[]
  activePlayerId?: string | null
}

export interface ReadyTickInput {
  nowMs: number
  poses: Array<LandmarkLike[] | undefined>
  meanLuma?: number
  aspect?: number
}

export interface ReadyCheckState {
  phase: ReadyPhase
  config: ReadyCheckConfig
  message: string | null
  messages: string[]
  framingOk: boolean
  calibration: CalibrationState | null
  stillness: StillnessState
  stillSinceMs: number | null
  baseline: Baseline | null
  handRaisedMs: number | null
  slots: SlotInfo[]
  startedAtMs: number
}

export function shouldSkipReadyCheck(
  baseline: Baseline | null | undefined,
  nowMs: number,
  skipMs = READY_SKIP_MS,
): boolean {
  if (!baseline) return false
  const age = nowMs - baseline.capturedAtMs
  // Reject "future" baselines (e.g. fixture timeScale artifacts).
  if (age < 0) return false
  return age <= skipMs
}

export function createReadyCheck(
  config: ReadyCheckConfig,
  nowMs: number,
  opts: {
    privacyAccepted?: boolean
    lastBaseline?: Baseline | null
  } = {},
): ReadyCheckState {
  const privacyOk = opts.privacyAccepted ?? hasAcceptedPrivacy()

  if (shouldSkipReadyCheck(opts.lastBaseline, nowMs)) {
    return {
      phase: 'done',
      config,
      message: null,
      messages: [],
      framingOk: true,
      calibration: null,
      stillness: createStillnessState(),
      stillSinceMs: null,
      baseline: opts.lastBaseline ?? null,
      handRaisedMs: null,
      slots: defaultSlots(config),
      startedAtMs: nowMs,
    }
  }

  return {
    phase: privacyOk ? 'framing' : 'privacy',
    config,
    message: privacyOk ? 'Step into the outline' : null,
    messages: privacyOk ? ['Step into the outline'] : [],
    framingOk: false,
    calibration: null,
    stillness: createStillnessState(),
    stillSinceMs: null,
    baseline: opts.lastBaseline ?? null,
    handRaisedMs: null,
    slots: defaultSlots(config),
    startedAtMs: nowMs,
  }
}

function defaultSlots(config: ReadyCheckConfig): SlotInfo[] {
  const players = config.familyPlayers ?? []
  const p0 =
    players.find((p) => p.id === config.activePlayerId) ?? players[0] ?? null
  const p1 = players.find((p) => p.id !== p0?.id) ?? players[1] ?? null
  const slots: SlotInfo[] = [
    {
      slot: 0,
      playerId: p0?.id ?? 'player-1',
      name: p0?.name ?? 'Kip',
      color: '#3dd6c6',
      kind: 'human',
    },
  ]
  if (config.playersNeeded >= 2) {
    slots.push({
      slot: 1,
      playerId: p1?.id ?? 'player-2',
      name: p1?.name ?? 'Pia',
      color: '#ff8c5a',
      kind: 'human',
    })
  }
  return slots
}

export function acceptPrivacyPhase(state: ReadyCheckState): ReadyCheckState {
  if (state.phase !== 'privacy') return state
  return {
    ...state,
    phase: 'framing',
    message: 'Step into the outline',
    messages: ['Step into the outline'],
  }
}

/** Keyboard / gamepad confirm during raise-hand (fixture + accessibility). */
export function confirmRaiseHand(
  state: ReadyCheckState,
  nowMs: number,
): ReadyCheckState {
  if (state.phase !== 'raise-hand') return state
  if (state.config.playersNeeded >= 2) {
    return {
      ...state,
      phase: 'lobby',
      handRaisedMs: nowMs,
      message: 'Waiting for player 2…',
      messages: ['Waiting for player 2…'],
      slots: defaultSlots(state.config),
    }
  }
  return {
    ...state,
    phase: 'done',
    handRaisedMs: nowMs,
    message: null,
    messages: [],
    slots: defaultSlots(state.config),
  }
}

function framingExtras(state: ReadyCheckState, input: ReadyTickInput) {
  return {
    meanLuma: input.meanLuma,
    aspect: input.aspect ?? 1,
    requirement: state.config.framing,
  }
}

function evaluateFraming(
  state: ReadyCheckState,
  pose: LandmarkLike[] | undefined,
  input: ReadyTickInput,
): FramingResult {
  const result = checkFraming(pose, framingExtras(state, input))
  if (!state.config.beginner) return result
  // Beginner: tolerate slightly short bbox ("small room").
  if (!result.bboxOk && result.messages.includes('step closer')) {
    const messages = result.messages.filter((m) => m !== 'step closer')
    const softened: FramingResult = {
      ...result,
      bboxOk: true,
      messages,
      message: messages[0] ?? null,
      ok: false,
    }
    softened.ok =
      softened.centerOk &&
      softened.lightingOk &&
      softened.sideOk &&
      (result.missing.length === 0 || state.config.framing === 'upper-body')
    return softened
  }
  return result
}

export function tickReadyCheck(
  state: ReadyCheckState,
  input: ReadyTickInput,
): ReadyCheckState {
  if (state.phase === 'privacy' || state.phase === 'done') return state

  const pose0 = input.poses[0]
  const framing = evaluateFraming(state, pose0, input)

  if (state.phase === 'framing') {
    if (!framing.ok) {
      return {
        ...state,
        framingOk: false,
        message: framing.message ?? 'Step into the outline',
        messages: framing.messages.length
          ? framing.messages
          : ['Step into the outline'],
        calibration: null,
        stillSinceMs: null,
        stillness: createStillnessState(),
      }
    }
    // Framing good → start calibration.
    return {
      ...state,
      phase: 'calibrating',
      framingOk: true,
      message: 'Hold still…',
      messages: ['Hold still…'],
      calibration: createCalibration(input.nowMs),
      stillness: createStillnessState(),
      stillSinceMs: input.nowMs,
    }
  }

  if (state.phase === 'calibrating') {
    if (!framing.ok || !pose0) {
      // Lost framing / empty frame — retry (fixes empty-calibration bug class).
      return {
        ...state,
        phase: 'framing',
        framingOk: false,
        message: framing.message ?? 'Come back into the frame',
        messages: framing.messages.length
          ? framing.messages
          : ['Come back into the frame'],
        calibration: null,
        stillSinceMs: null,
        stillness: createStillnessState(),
      }
    }

    const joints = toJoints(pose0)
    const body = buildBodyFrame(0, joints, joints, state.baseline, input.aspect ?? 1)
    let calibration = state.calibration ?? createCalibration(input.nowMs)
    calibration = pushCalibrationSample(calibration, body)

    const L0 = body.L > 1e-4 ? body.L : 0.25
    const { state: stillness, output } = updateStillness(
      state.stillness,
      pose0,
      L0,
      input.nowMs,
      { beginner: state.config.beginner },
    )

    let stillSinceMs = state.stillSinceMs
    if (!output.still) {
      stillSinceMs = null
    } else if (stillSinceMs == null) {
      stillSinceMs = input.nowMs
    }

    const heldLongEnough =
      stillSinceMs != null &&
      input.nowMs - stillSinceMs >= CALIBRATION_STILL_MS &&
      calibration.samples >= CALIBRATION_MIN_SAMPLES

    if (!heldLongEnough) {
      return {
        ...state,
        framingOk: true,
        calibration,
        stillness,
        stillSinceMs,
        message: output.still ? 'Hold still…' : 'Stand still to calibrate',
        messages: [output.still ? 'Hold still…' : 'Stand still to calibrate'],
      }
    }

    const baseline = finalizeBaseline(calibration, input.nowMs)
    if (!baseline) {
      return {
        ...state,
        calibration,
        stillness,
        stillSinceMs,
        message: 'Hold still…',
        messages: ['Hold still…'],
      }
    }

    return {
      ...state,
      phase: 'raise-hand',
      framingOk: true,
      calibration: null,
      stillness: createStillnessState(),
      stillSinceMs: null,
      baseline,
      handRaisedMs: null,
      message: 'Raise a hand to start',
      messages: ['Raise a hand to start'],
    }
  }

  if (state.phase === 'raise-hand') {
    if (!framing.ok) {
      return {
        ...state,
        phase: 'framing',
        framingOk: false,
        message: framing.message ?? 'Step into the outline',
        messages: framing.messages.length
          ? framing.messages
          : ['Step into the outline'],
        handRaisedMs: null,
      }
    }
    if (!isHandRaised(pose0)) {
      return {
        ...state,
        framingOk: true,
        handRaisedMs: null,
        message: 'Raise a hand to start',
        messages: ['Raise a hand to start'],
      }
    }
    // Brief confirm so a flicker doesn't start.
    const handRaisedMs = state.handRaisedMs ?? input.nowMs
    if (input.nowMs - handRaisedMs < 250) {
      return {
        ...state,
        framingOk: true,
        handRaisedMs,
        message: 'Hold it…',
        messages: ['Hold it…'],
      }
    }
    if (state.config.playersNeeded >= 2) {
      return {
        ...state,
        phase: 'lobby',
        handRaisedMs,
        message: 'Waiting for player 2…',
        messages: ['Waiting for player 2…'],
        slots: defaultSlots(state.config),
      }
    }
    return {
      ...state,
      phase: 'done',
      handRaisedMs,
      message: null,
      messages: [],
      slots: defaultSlots(state.config),
    }
  }

  if (state.phase === 'lobby') {
    const pose1 = input.poses[1]
    const f0 = evaluateFraming(state, pose0, input)
    const f1 = evaluateFraming(state, pose1, input)
    if (!f0.ok) {
      return {
        ...state,
        message: `Kip: ${f0.message ?? 'step into frame'}`,
        messages: [`Kip: ${f0.message ?? 'step into frame'}`],
      }
    }
    if (!pose1 || !f1.ok) {
      return {
        ...state,
        message: 'Waiting for player 2…',
        messages: ['Waiting for player 2…', f1.message].filter(Boolean) as string[],
      }
    }
    return {
      ...state,
      phase: 'done',
      message: null,
      messages: [],
      slots: defaultSlots(state.config),
    }
  }

  return state
}

/** Assign / swap family players onto left/right lobby slots. */
export function assignLobbySlot(
  state: ReadyCheckState,
  slot: 0 | 1,
  player: FamilyPlayerOpt,
): ReadyCheckState {
  const slots = state.slots.map((s) =>
    s.slot === slot
      ? { ...s, playerId: player.id, name: player.name, kind: 'human' as const }
      : s.playerId === player.id
        ? {
            ...s,
            playerId: state.slots[slot]?.playerId ?? s.playerId,
            name: state.slots[slot]?.name ?? s.name,
          }
        : s,
  )
  return { ...state, slots }
}
