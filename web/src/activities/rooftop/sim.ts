import { mulberry32, type Rng } from '../../engine/rng'

export const TRACK_M = 400
export const RACE_LIMIT_MS = 60_000
export const SPEED_MPS = 8
export const STUMBLE_MS = 700
export const JUMP_MS = 640
export const DUCK_MS = 640

export type ObstacleKind = 'hurdle' | 'crate' | 'fan' | 'gem'
export type AiDifficulty = 'easy' | 'normal' | 'hard'

export const AI_SUCCESS: Record<AiDifficulty, number> = {
  easy: 0.7,
  normal: 0.85,
  hard: 0.95,
}

export interface Obstacle {
  z: number
  kind: ObstacleKind
}

export interface RunnerState {
  z: number
  airMs: number
  duckMs: number
  penaltyMs: number
  gems: number
  next: number
  misses: number
  clears: number
}

export interface RaceState {
  tMs: number
  track: Obstacle[]
  runners: RunnerState[]
  done: boolean
}

export interface RunnerAction {
  jump: boolean
  duck: boolean
}

const KINDS: ObstacleKind[] = ['hurdle', 'crate', 'fan', 'gem']

/** Same obstacle list for every lane. */
export function buildTrack(seed: number): Obstacle[] {
  const rng = mulberry32(seed)
  const track: Obstacle[] = []
  let z = 22
  while (z < TRACK_M - 10) {
    track.push({ z, kind: KINDS[Math.floor(rng() * KINDS.length)]! })
    z += 12 + Math.floor(rng() * 8)
  }
  return track
}

export function createRunner(): RunnerState {
  return { z: 0, airMs: 0, duckMs: 0, penaltyMs: 0, gems: 0, next: 0, misses: 0, clears: 0 }
}

export function createRace(seed: number, runners = 2): RaceState {
  return { tMs: 0, track: buildTrack(seed), runners: Array.from({ length: runners }, createRunner), done: false }
}

export function rollSuccess(rng: Rng, rate: number): boolean {
  return rng() < rate
}

/** Planned clear/miss for each obstacle. The roll is the success rate the tests measure. */
export function planAi(track: Obstacle[], seed: number, difficulty: AiDifficulty): boolean[] {
  const rng = mulberry32(seed)
  const rate = AI_SUCCESS[difficulty]
  return track.map(() => rollSuccess(rng, rate))
}

export function aiAction(track: Obstacle[], runner: RunnerState, plan: readonly boolean[]): RunnerAction {
  const obstacle = track[runner.next]
  if (!obstacle) return { jump: false, duck: false }
  const dist = obstacle.z - runner.z
  if (dist > 3.6 || dist < 0.2) return { jump: false, duck: false }
  if (!plan[runner.next]) return { jump: false, duck: false }
  if (obstacle.kind === 'fan') return { jump: false, duck: true }
  if (obstacle.kind === 'gem') return { jump: false, duck: false }
  return { jump: true, duck: false }
}

function resolve(runner: RunnerState, obstacle: Obstacle): RunnerState {
  const jumping = runner.airMs > 0
  const ducking = runner.duckMs > 0
  if (obstacle.kind === 'gem') {
    return ducking ? { ...runner, misses: runner.misses + 1 } : { ...runner, gems: runner.gems + 1, clears: runner.clears + 1 }
  }
  const ok = obstacle.kind === 'fan' ? ducking : jumping
  if (ok) return { ...runner, clears: runner.clears + 1 }
  return { ...runner, misses: runner.misses + 1, penaltyMs: runner.penaltyMs + STUMBLE_MS }
}

export function stepRunner(runner: RunnerState, track: readonly Obstacle[], action: RunnerAction, dtMs: number): RunnerState {
  let next = { ...runner }
  if (action.jump && next.airMs <= 0 && next.duckMs <= 0) next.airMs = JUMP_MS
  else if (action.duck && next.airMs <= 0) next.duckMs = DUCK_MS
  next.airMs = Math.max(0, next.airMs - dtMs)
  next.duckMs = Math.max(0, next.duckMs - dtMs)
  if (next.penaltyMs > 0) {
    next.penaltyMs = Math.max(0, next.penaltyMs - dtMs)
  } else {
    next.z += SPEED_MPS * (dtMs / 1000)
  }
  while (track[next.next] && next.z >= track[next.next]!.z) {
    next = { ...resolve(next, track[next.next]!), next: next.next + 1 }
  }
  return next
}

export function stepRace(state: RaceState, actions: readonly RunnerAction[], dtMs: number): RaceState {
  if (state.done) return state
  const runners = state.runners.map((runner, i) => stepRunner(runner, state.track, actions[i] ?? { jump: false, duck: false }, dtMs))
  const tMs = state.tMs + dtMs
  const done = runners.every((r) => r.z >= TRACK_M) || tMs >= RACE_LIMIT_MS
  return { ...state, tMs, runners, done }
}

export interface RaceResult {
  ms: number
  finished: boolean
  gems: number
  misses: number
}

export function runnerResult(state: RaceState, index: number): RaceResult {
  const runner = state.runners[index]!
  return {
    ms: state.tMs,
    finished: runner.z >= TRACK_M,
    gems: runner.gems,
    misses: runner.misses,
  }
}

/** Headless race. Perfect runners jump and duck on time. An AI runner uses its plan. */
export function runRace(
  seed: number,
  policies: Array<'perfect' | { ai: AiDifficulty; planSeed: number }>,
): RaceState {
  let state = createRace(seed, policies.length)
  const plans = policies.map((policy) =>
    policy === 'perfect' ? state.track.map(() => true) : planAi(state.track, policy.planSeed, policy.ai),
  )
  while (!state.done) {
    const actions = state.runners.map((runner, i) =>
      policies[i] === 'perfect' ? perfectAction(state.track, runner) : aiAction(state.track, runner, plans[i]!),
    )
    state = stepRace(state, actions, 16)
  }
  return state
}

function perfectAction(track: readonly Obstacle[], runner: RunnerState): RunnerAction {
  const obstacle = track[runner.next]
  if (!obstacle) return { jump: false, duck: false }
  const dist = obstacle.z - runner.z
  if (dist > 3.6 || dist < 0.2) return { jump: false, duck: false }
  if (obstacle.kind === 'fan') return { jump: false, duck: true }
  if (obstacle.kind === 'gem') return { jump: false, duck: false }
  return { jump: true, duck: false }
}
