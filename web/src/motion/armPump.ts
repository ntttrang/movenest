/** Arm cycle power for Dragon Paddle (roadmap §4). */

export const ARM_PUMP_LOW = -0.3
export const ARM_PUMP_HIGH = 0.4
export const ARM_PUMP_MAX_CYCLE_MS = 1500

export interface ArmPumpConfig {
  low?: number
  high?: number
  maxCycleMs?: number
  windowMs?: number
}

export type ArmPhase = 'neutral' | 'low' | 'high'

export interface ArmSideState {
  phase: ArmPhase
  cycleStartMs: number | null
  amplitudes: number[]
  cycleTimesMs: number[]
  lastAmplitude: number
}

export interface ArmPumpState {
  left: ArmSideState
  right: ArmSideState
}

export interface ArmPumpOutput {
  /** cycles/s · mean amplitude over both arms. */
  power: number
  leftCyclesPerSec: number
  rightCyclesPerSec: number
  leftCycle: boolean
  rightCycle: boolean
}

function createSide(): ArmSideState {
  return {
    phase: 'neutral',
    cycleStartMs: null,
    amplitudes: [],
    cycleTimesMs: [],
    lastAmplitude: 0,
  }
}

export function createArmPumpState(): ArmPumpState {
  return { left: createSide(), right: createSide() }
}

/** a = (wristY − shoulderY) / L — positive when wrist is below shoulder. */
export function armSignal(wristY: number, shoulderY: number, L: number): number {
  if (!(L > 1e-6)) return 0
  return (wristY - shoulderY) / L
}

function updateSide(
  side: ArmSideState,
  a: number,
  nowMs: number,
  config: ArmPumpConfig,
): { state: ArmSideState; cycle: boolean } {
  const low = config.low ?? ARM_PUMP_LOW
  const high = config.high ?? ARM_PUMP_HIGH
  const maxCycleMs = config.maxCycleMs ?? ARM_PUMP_MAX_CYCLE_MS
  const windowMs = config.windowMs ?? 2000

  let { phase, cycleStartMs, amplitudes, cycleTimesMs, lastAmplitude } = side
  amplitudes = amplitudes.filter((_, i) => {
    const t = cycleTimesMs[i]
    return t !== undefined && nowMs - t <= windowMs
  })
  cycleTimesMs = cycleTimesMs.filter((t) => nowMs - t <= windowMs)

  let cycle = false
  lastAmplitude = Math.max(lastAmplitude, Math.abs(a))

  if (phase === 'high' && a < low) {
    // Completed low → high → back below θ_low.
    if (cycleStartMs !== null && nowMs - cycleStartMs <= maxCycleMs) {
      cycle = true
      cycleTimesMs = [...cycleTimesMs, nowMs]
      amplitudes = [...amplitudes, lastAmplitude]
    }
    phase = 'low'
    cycleStartMs = nowMs
    lastAmplitude = Math.abs(a)
  } else if (phase === 'neutral' && a < low) {
    phase = 'low'
    cycleStartMs = nowMs
    lastAmplitude = Math.abs(a)
  } else if (phase === 'low' && a > high) {
    phase = 'high'
    lastAmplitude = Math.max(lastAmplitude, Math.abs(a))
  }

  return {
    state: { phase, cycleStartMs, amplitudes, cycleTimesMs, lastAmplitude },
    cycle,
  }
}

function sideCadence(side: ArmSideState, nowMs: number, windowMs: number): number {
  const times = side.cycleTimesMs.filter((t) => nowMs - t <= windowMs)
  if (times.length === 0) return 0
  if (times.length === 1) return 1 / (windowMs / 1000)
  const span = (times[times.length - 1]! - times[0]!) / 1000
  if (span <= 1e-6) return 0
  return (times.length - 1) / span
}

export function updateArmPump(
  state: ArmPumpState,
  arms: {
    left: { wristY: number; shoulderY: number } | null
    right: { wristY: number; shoulderY: number } | null
    L: number
  },
  nowMs: number,
  config: ArmPumpConfig = {},
): { state: ArmPumpState; output: ArmPumpOutput } {
  const windowMs = config.windowMs ?? 2000
  let left = state.left
  let right = state.right
  let leftCycle = false
  let rightCycle = false

  if (arms.left) {
    const a = armSignal(arms.left.wristY, arms.left.shoulderY, arms.L)
    const u = updateSide(left, a, nowMs, config)
    left = u.state
    leftCycle = u.cycle
  }
  if (arms.right) {
    const a = armSignal(arms.right.wristY, arms.right.shoulderY, arms.L)
    const u = updateSide(right, a, nowMs, config)
    right = u.state
    rightCycle = u.cycle
  }

  const leftCps = sideCadence(left, nowMs, windowMs)
  const rightCps = sideCadence(right, nowMs, windowMs)
  const amps = [...left.amplitudes, ...right.amplitudes]
  const meanAmp = amps.length ? amps.reduce((s, v) => s + v, 0) / amps.length : 0
  const power = ((leftCps + rightCps) / 2) * meanAmp

  return {
    state: { left, right },
    output: {
      power,
      leftCyclesPerSec: leftCps,
      rightCyclesPerSec: rightCps,
      leftCycle,
      rightCycle,
    },
  }
}
