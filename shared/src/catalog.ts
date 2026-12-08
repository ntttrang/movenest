import type { Activity, Difficulty, Score } from './domain.js'

export const CATALOG_VERSION = 1

export const GAME_IDS = [
  'touch-targets',
  'duck-jump',
  'dumpling-catch',
  'jelly-bonk',
  'statue-stop',
  'rain-maker',
  'pancake-stack',
  'dragon-paddle',
  'lantern-keeper',
  'chefs-order',
  'ufo-weave',
  'comet-patrol',
  'rooftop-rush',
] as const
export type GameId = (typeof GAME_IDS)[number]

export const EXERCISE_IDS = [
  'squat',
  'reverse-lunge',
  'jumping-jack',
  'high-knees',
  'knee-tap',
  'side-leg-raise',
  'squat-hold',
  'wall-push-up',
  'standing-plank',
  'standing-hip-hinge',
] as const
export type ExerciseId = (typeof EXERCISE_IDS)[number]

export const WORKOUT_IDS = [
  'wake-up-five',
  'leg-day-lite',
  'cardio-burst',
  'core-builder',
  'family-circuit',
] as const
export type WorkoutId = (typeof WORKOUT_IDS)[number]

export const FLOW_SESSION_IDS = [
  'sunrise-stretch',
  'little-tree',
  'moon-breath',
  'starlight-rest',
  'warrior-path',
  'balance-builders',
  'desk-unwind',
  'floor-flow',
  'hip-opener',
] as const
export type FlowSessionId = (typeof FLOW_SESSION_IDS)[number]

/** Existing v1 ids kept; remaining 25 are Breathe & Bend pose slugs. */
export const YOGA_POSE_IDS = [
  'tree',
  'warrior2',
  'chair',
  'mountain',
  'warrior1',
  'reverse-warrior',
  'triangle',
  'extended-side-angle',
  'goddess',
  'crescent-lunge',
  'standing-forward-fold',
  'half-lift',
  'standing-side-bend',
  'warrior3',
  'dancer',
  'eagle',
  'downward-dog',
  'plank',
  'cobra',
  'childs-pose',
  'cat',
  'cow',
  'low-lunge',
  'bridge',
  'easy-seat',
  'butterfly',
  'seated-forward-fold',
  'seated-twist',
] as const
export type YogaPoseId = (typeof YOGA_POSE_IDS)[number]

export type ActivityKey =
  | `game:${GameId}`
  | `exercise:${ExerciseId}`
  | `workout:${WorkoutId}`
  | `pose:${YogaPoseId}`
  | `flow:${FlowSessionId}`
  | 'party:nest-party'

export interface CatalogEntry {
  key: ActivityKey
  title: string
  family: 'party' | 'arcade' | 'exercise' | 'workout' | 'pose' | 'flow'
  scoreKind: Score['kind']
  better: 'higher' | 'lower'
  combine: 'sum' | 'max' | 'min'
  minutes: number
  intensity: 'calm' | 'moderate' | 'vigorous'
  level: Difficulty
  players: 1 | 2 | '1-2'
  framing: 'full-body' | 'hips-up' | 'upper-body' | 'side-floor' | 'none'
  unlockAfter?: ActivityKey[]
  description: string
}

export interface ActivityRankRules {
  combine: 'sum' | 'max' | 'min'
  better: 'higher' | 'lower'
}

/**
 * How a leaderboard folds sessions for a key. Mirrors the catalog entries
 * without pulling titles and descriptions into the first load.
 * Holds, flows, and workouts keep the best score. Rooftop Rush keeps the fastest time.
 */
export function activityRankRules(key: ActivityKey): ActivityRankRules {
  if (key === 'game:rooftop-rush') return { combine: 'min', better: 'lower' }
  if (
    key.startsWith('pose:') ||
    key.startsWith('flow:') ||
    key.startsWith('workout:') ||
    key === 'exercise:squat-hold' ||
    key === 'exercise:standing-plank'
  ) {
    return { combine: 'max', better: 'higher' }
  }
  return { combine: 'sum', better: 'higher' }
}

/** Canonical key for any Activity, including v1 shapes. */
export function activityKey(a: Activity): ActivityKey {
  switch (a.kind) {
    case 'squat':
      return 'exercise:squat'
    case 'targets':
      return 'game:touch-targets'
    case 'dodge':
      return 'game:duck-jump'
    case 'yoga':
      return `pose:${a.pose}`
    case 'game':
      return `game:${a.game}`
    case 'exercise':
      return `exercise:${a.exercise}`
    case 'workout':
      return `workout:${a.workout}`
    case 'flow':
      return `flow:${a.session}`
    case 'party':
      return 'party:nest-party'
  }
}

/** Rebuild an Activity from a catalog key (v2 shapes for new kinds). */
export function activityFromKey(key: ActivityKey): Activity {
  if (key === 'party:nest-party') return { kind: 'party' }
  const colon = key.indexOf(':')
  const family = key.slice(0, colon)
  const id = key.slice(colon + 1)
  switch (family) {
    case 'game':
      return { kind: 'game', game: id as GameId }
    case 'exercise':
      return { kind: 'exercise', exercise: id as ExerciseId }
    case 'workout':
      return { kind: 'workout', workout: id as WorkoutId }
    case 'pose':
      return { kind: 'yoga', pose: id as YogaPoseId }
    case 'flow':
      return { kind: 'flow', session: id as FlowSessionId }
    default:
      return { kind: 'squat' }
  }
}

const GAME_ID_SET = new Set<string>(GAME_IDS)
const EXERCISE_ID_SET = new Set<string>(EXERCISE_IDS)
const WORKOUT_ID_SET = new Set<string>(WORKOUT_IDS)
const POSE_ID_SET = new Set<string>(YOGA_POSE_IDS)
const FLOW_ID_SET = new Set<string>(FLOW_SESSION_IDS)

/** True for catalog keys. Uses the id lists so callers do not pull the catalog data. */
export function isActivityKey(value: string): value is ActivityKey {
  const colon = value.indexOf(':')
  if (colon <= 0) return false
  const family = value.slice(0, colon)
  const id = value.slice(colon + 1)
  switch (family) {
    case 'game':
      return GAME_ID_SET.has(id)
    case 'exercise':
      return EXERCISE_ID_SET.has(id)
    case 'workout':
      return WORKOUT_ID_SET.has(id)
    case 'pose':
      return POSE_ID_SET.has(id)
    case 'flow':
      return FLOW_ID_SET.has(id)
    case 'party':
      return value === 'party:nest-party'
    default:
      return false
  }
}
