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

type EntryInput = Omit<CatalogEntry, 'key'>

function entry<K extends ActivityKey>(key: K, input: EntryInput): CatalogEntry {
  return { key, ...input }
}

const GAMES: Record<GameId, EntryInput> = {
  'touch-targets': {
    title: 'Touch Targets',
    family: 'arcade',
    scoreKind: 'points',
    better: 'higher',
    combine: 'sum',
    minutes: 2,
    intensity: 'moderate',
    level: 'beginner',
    players: '1-2',
    framing: 'full-body',
    description: 'Reach glowing targets with your hands. Hits score; misses cost points.',
  },
  'duck-jump': {
    title: 'Duck & Jump',
    family: 'arcade',
    scoreKind: 'points',
    better: 'higher',
    combine: 'sum',
    minutes: 2,
    intensity: 'vigorous',
    level: 'beginner',
    players: '1-2',
    framing: 'full-body',
    description: 'Duck under bars and jump over beams. Stay in frame and keep moving.',
  },
  'dumpling-catch': {
    title: 'Dumpling Catch',
    family: 'arcade',
    scoreKind: 'points',
    better: 'higher',
    combine: 'sum',
    minutes: 1,
    intensity: 'moderate',
    level: 'beginner',
    players: '1-2',
    framing: 'hips-up',
    description: 'Hold a steamer basket between your hands and catch dumplings; dodge chilies.',
  },
  'jelly-bonk': {
    title: 'Jelly Bonk',
    family: 'arcade',
    scoreKind: 'points',
    better: 'higher',
    combine: 'sum',
    minutes: 1,
    intensity: 'moderate',
    level: 'beginner',
    players: '1-2',
    framing: 'hips-up',
    description: 'Bonk drifting jellyfish with a diver helmet drawn on your head.',
  },
  'statue-stop': {
    title: 'Statue Stop',
    family: 'arcade',
    scoreKind: 'points',
    better: 'higher',
    combine: 'sum',
    minutes: 1,
    intensity: 'moderate',
    level: 'beginner',
    players: '1-2',
    framing: 'full-body',
    description: 'Dance while the music plays; freeze when Tock spins around.',
  },
  'rain-maker': {
    title: 'Rain Maker',
    family: 'arcade',
    scoreKind: 'points',
    better: 'higher',
    combine: 'sum',
    minutes: 1,
    intensity: 'moderate',
    level: 'intermediate',
    players: '1-2',
    framing: 'full-body',
    description: 'Squat to rain on thirsty flowers, not on picnics, as a cloud over a garden.',
  },
  'pancake-stack': {
    title: 'Pancake Stack',
    family: 'arcade',
    scoreKind: 'points',
    better: 'higher',
    combine: 'sum',
    minutes: 1,
    intensity: 'moderate',
    level: 'intermediate',
    players: '1-2',
    framing: 'full-body',
    description: 'Duck to drop swinging pancakes onto your plate. Tallest stack wins.',
  },
  'dragon-paddle': {
    title: 'Dragon Paddle',
    family: 'arcade',
    scoreKind: 'points',
    better: 'higher',
    combine: 'sum',
    minutes: 1,
    intensity: 'vigorous',
    level: 'intermediate',
    players: '1-2',
    framing: 'hips-up',
    description: 'Pump your arms to paddle a dragon boat to the finish line.',
  },
  'lantern-keeper': {
    title: 'Lantern Keeper',
    family: 'arcade',
    scoreKind: 'points',
    better: 'higher',
    combine: 'sum',
    minutes: 1,
    intensity: 'moderate',
    level: 'intermediate',
    players: '1-2',
    framing: 'hips-up',
    description: 'Carry a paper lantern between your hands and keep moths away.',
  },
  'chefs-order': {
    title: "Chef's Order",
    family: 'arcade',
    scoreKind: 'points',
    better: 'higher',
    combine: 'sum',
    minutes: 1,
    intensity: 'moderate',
    level: 'intermediate',
    players: '1-2',
    framing: 'hips-up',
    description: 'Grab the ingredient Chef Bao calls before your opponent does.',
  },
  'ufo-weave': {
    title: 'UFO Weave',
    family: 'arcade',
    scoreKind: 'points',
    better: 'higher',
    combine: 'sum',
    minutes: 1,
    intensity: 'vigorous',
    level: 'intermediate',
    players: '1-2',
    framing: 'hips-up',
    description: 'Lean and duck to weave your head-piloted UFO through asteroids.',
  },
  'comet-patrol': {
    title: 'Comet Patrol',
    family: 'arcade',
    scoreKind: 'points',
    better: 'higher',
    combine: 'sum',
    minutes: 2,
    intensity: 'vigorous',
    level: 'intermediate',
    players: 1,
    framing: 'full-body',
    description: 'Step to steer a patrol ship; jog in place to recharge the auto-fire.',
  },
  'rooftop-rush': {
    title: 'Rooftop Rush',
    family: 'arcade',
    scoreKind: 'time',
    better: 'lower',
    combine: 'min',
    minutes: 3,
    intensity: 'vigorous',
    level: 'advanced',
    players: '1-2',
    framing: 'full-body',
    description: 'Hop hurdles, duck fans, and collect lantern gems on a rooftop race.',
  },
}

const EXERCISES: Record<ExerciseId, EntryInput> = {
  squat: {
    title: 'Squat',
    family: 'exercise',
    scoreKind: 'reps',
    better: 'higher',
    combine: 'sum',
    minutes: 3,
    intensity: 'moderate',
    level: 'beginner',
    players: '1-2',
    framing: 'full-body',
    description: 'Sit back and stand tall. Count clean reps with knees tracking out.',
  },
  'reverse-lunge': {
    title: 'Reverse Lunge',
    family: 'exercise',
    scoreKind: 'reps',
    better: 'higher',
    combine: 'sum',
    minutes: 3,
    intensity: 'moderate',
    level: 'beginner',
    players: 1,
    framing: 'full-body',
    description: 'Step back into alternating lunges. Front knee stays over the ankle.',
  },
  'jumping-jack': {
    title: 'Jumping Jack',
    family: 'exercise',
    scoreKind: 'reps',
    better: 'higher',
    combine: 'sum',
    minutes: 2,
    intensity: 'vigorous',
    level: 'beginner',
    players: 1,
    framing: 'full-body',
    description: 'Open and close with arms all the way up and feet wide.',
  },
  'high-knees': {
    title: 'High Knees',
    family: 'exercise',
    scoreKind: 'reps',
    better: 'higher',
    combine: 'sum',
    minutes: 2,
    intensity: 'vigorous',
    level: 'beginner',
    players: 1,
    framing: 'hips-up',
    description: 'Jog in place lifting knees to hip height. Keep the cadence.',
  },
  'knee-tap': {
    title: 'Cross-Body Knee Tap',
    family: 'exercise',
    scoreKind: 'reps',
    better: 'higher',
    combine: 'sum',
    minutes: 2,
    intensity: 'moderate',
    level: 'beginner',
    players: 1,
    framing: 'hips-up',
    description: 'Lift a knee and tap it with the opposite hand across midline.',
  },
  'side-leg-raise': {
    title: 'Side Leg Raise',
    family: 'exercise',
    scoreKind: 'reps',
    better: 'higher',
    combine: 'sum',
    minutes: 3,
    intensity: 'moderate',
    level: 'intermediate',
    players: 1,
    framing: 'full-body',
    description: 'Abduct each leg past 30° while standing tall with no torso lean.',
  },
  'squat-hold': {
    title: 'Squat Hold',
    family: 'exercise',
    scoreKind: 'hold',
    better: 'higher',
    combine: 'max',
    minutes: 2,
    intensity: 'moderate',
    level: 'beginner',
    players: 1,
    framing: 'full-body',
    description: 'Hold a deep squat still. Sit lower and stay quiet in the hold.',
  },
  'wall-push-up': {
    title: 'Wall Push-Up',
    family: 'exercise',
    scoreKind: 'reps',
    better: 'higher',
    combine: 'sum',
    minutes: 3,
    intensity: 'moderate',
    level: 'beginner',
    players: 1,
    framing: 'upper-body',
    description: 'Standing wall push-ups. Keep a straight body line and go lower.',
  },
  'standing-plank': {
    title: 'Standing Plank',
    family: 'exercise',
    scoreKind: 'hold',
    better: 'higher',
    combine: 'max',
    minutes: 2,
    intensity: 'moderate',
    level: 'beginner',
    players: 1,
    framing: 'upper-body',
    description: 'Arms to a wall or desk; hold a still body line without sagging.',
  },
  'standing-hip-hinge': {
    title: 'Standing Hip Hinge',
    family: 'exercise',
    scoreKind: 'reps',
    better: 'higher',
    combine: 'sum',
    minutes: 3,
    intensity: 'moderate',
    level: 'beginner',
    players: 1,
    framing: 'hips-up',
    description: 'Hinge from the hips to depth, then stand tall. No floor bridge.',
  },
}

const WORKOUTS: Record<WorkoutId, EntryInput> = {
  'wake-up-five': {
    title: 'Wake-Up Five',
    family: 'workout',
    scoreKind: 'workout',
    better: 'higher',
    combine: 'max',
    minutes: 5,
    intensity: 'moderate',
    level: 'beginner',
    players: 1,
    framing: 'full-body',
    description: 'Five-minute morning circuit: jacks, squats, high knees, lunges, squat hold.',
  },
  'leg-day-lite': {
    title: 'Leg Day Lite',
    family: 'workout',
    scoreKind: 'workout',
    better: 'higher',
    combine: 'max',
    minutes: 10,
    intensity: 'moderate',
    level: 'beginner',
    players: 1,
    framing: 'full-body',
    description: 'Two rounds of squats, reverse lunges, squat hold, and jumping jacks.',
  },
  'cardio-burst': {
    title: 'Cardio Burst',
    family: 'workout',
    scoreKind: 'workout',
    better: 'higher',
    combine: 'max',
    minutes: 8,
    intensity: 'vigorous',
    level: 'intermediate',
    players: 1,
    framing: 'full-body',
    description: '30s on / 15s off intervals of jacks, high knees, squats, and lunges.',
  },
  'core-builder': {
    title: 'Core Builder',
    family: 'workout',
    scoreKind: 'workout',
    better: 'higher',
    combine: 'max',
    minutes: 8,
    intensity: 'moderate',
    level: 'intermediate',
    players: 1,
    framing: 'full-body',
    description: 'Standing plank, knee taps, hip hinges, wall push-ups, and side leg raises.',
  },
  'family-circuit': {
    title: 'Family Circuit',
    family: 'workout',
    scoreKind: 'workout',
    better: 'higher',
    combine: 'max',
    minutes: 10,
    intensity: 'moderate',
    level: 'beginner',
    players: 2,
    framing: 'full-body',
    description: 'Co-op totals alternating with versus blocks for two players.',
  },
}

const POSE_TITLES: Record<YogaPoseId, string> = {
  tree: 'Tree',
  warrior2: 'Warrior II',
  chair: 'Chair',
  mountain: 'Mountain',
  warrior1: 'Warrior I',
  'reverse-warrior': 'Reverse Warrior',
  triangle: 'Triangle',
  'extended-side-angle': 'Extended Side Angle',
  goddess: 'Goddess',
  'crescent-lunge': 'Crescent Lunge',
  'standing-forward-fold': 'Standing Forward Fold',
  'half-lift': 'Half Lift',
  'standing-side-bend': 'Standing Side Bend',
  warrior3: 'Warrior III',
  dancer: 'Dancer',
  eagle: 'Eagle',
  'downward-dog': 'Downward Dog',
  plank: 'Plank',
  cobra: 'Cobra',
  'childs-pose': "Child's Pose",
  cat: 'Cat',
  cow: 'Cow',
  'low-lunge': 'Low Lunge',
  bridge: 'Bridge',
  'easy-seat': 'Easy Seat',
  butterfly: 'Butterfly',
  'seated-forward-fold': 'Seated Forward Fold',
  'seated-twist': 'Seated Twist',
}

const ADVANCED_POSES = new Set<YogaPoseId>(['dancer', 'eagle', 'warrior3'])
const FLOOR_POSES = new Set<YogaPoseId>([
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
])

function poseEntry(pose: YogaPoseId): CatalogEntry {
  const framing = FLOOR_POSES.has(pose)
    ? pose === 'easy-seat' ||
      pose === 'butterfly' ||
      pose === 'seated-forward-fold' ||
      pose === 'seated-twist'
      ? 'upper-body'
      : 'side-floor'
    : 'full-body'
  return entry(`pose:${pose}`, {
    title: POSE_TITLES[pose],
    family: 'pose',
    scoreKind: 'hold',
    better: 'higher',
    combine: 'max',
    minutes: 1,
    intensity: 'calm',
    level: ADVANCED_POSES.has(pose) ? 'advanced' : 'beginner',
    players: 1,
    framing,
    description: `Hold ${POSE_TITLES[pose]} with a matched outline; stillness gates the timer.`,
  })
}

const FLOWS: Record<FlowSessionId, EntryInput> = {
  'sunrise-stretch': {
    title: 'Sunrise Stretch',
    family: 'flow',
    scoreKind: 'flow',
    better: 'higher',
    combine: 'max',
    minutes: 6,
    intensity: 'calm',
    level: 'beginner',
    players: 1,
    framing: 'full-body',
    description: 'Gentle standing sequence: Mountain, side bend, fold, half lift, Chair.',
  },
  'little-tree': {
    title: 'Little Tree Adventure',
    family: 'flow',
    scoreKind: 'flow',
    better: 'higher',
    combine: 'max',
    minutes: 5,
    intensity: 'calm',
    level: 'beginner',
    players: 1,
    framing: 'full-body',
    description: 'Kid-friendly flow with Mountain, Tree, Goddess, Chair, and Warrior II.',
  },
  'moon-breath': {
    title: 'Moon Breath',
    family: 'flow',
    scoreKind: 'flow',
    better: 'higher',
    combine: 'max',
    minutes: 4,
    intensity: 'calm',
    level: 'beginner',
    players: 1,
    framing: 'upper-body',
    description: 'Easy Seat with a waxing moon box-breathing guide.',
  },
  'starlight-rest': {
    title: 'Starlight Rest',
    family: 'flow',
    scoreKind: 'flow',
    better: 'higher',
    combine: 'max',
    minutes: 6,
    intensity: 'calm',
    level: 'beginner',
    players: 1,
    framing: 'side-floor',
    description: "Child's Pose into a stillness body scan, then Easy Seat breaths.",
  },
  'warrior-path': {
    title: 'Warrior Path',
    family: 'flow',
    scoreKind: 'flow',
    better: 'higher',
    combine: 'max',
    minutes: 10,
    intensity: 'moderate',
    level: 'intermediate',
    players: 1,
    framing: 'full-body',
    description: 'Warrior I/II, Reverse Warrior, Extended Side Angle, Triangle, Goddess.',
  },
  'balance-builders': {
    title: 'Balance Builders',
    family: 'flow',
    scoreKind: 'flow',
    better: 'higher',
    combine: 'max',
    minutes: 8,
    intensity: 'moderate',
    level: 'advanced',
    players: 1,
    framing: 'full-body',
    unlockAfter: ['flow:warrior-path'],
    description: 'Tree, Warrior III, Dancer, Eagle, and Mountain for balance challenge.',
  },
  'desk-unwind': {
    title: 'Desk Unwind',
    family: 'flow',
    scoreKind: 'flow',
    better: 'higher',
    combine: 'max',
    minutes: 5,
    intensity: 'calm',
    level: 'beginner',
    players: 1,
    framing: 'upper-body',
    description: 'Seated upper-body unwind for a laptop-on-desk framing.',
  },
  'floor-flow': {
    title: 'Floor Flow',
    family: 'flow',
    scoreKind: 'flow',
    better: 'higher',
    combine: 'max',
    minutes: 10,
    intensity: 'moderate',
    level: 'intermediate',
    players: 1,
    framing: 'side-floor',
    description: 'Cat, Cow, Downward Dog, Plank, Cobra, Child’s Pose, Low Lunge.',
  },
  'hip-opener': {
    title: 'Hip & Hamstring Opener',
    family: 'flow',
    scoreKind: 'flow',
    better: 'higher',
    combine: 'max',
    minutes: 8,
    intensity: 'calm',
    level: 'beginner',
    players: 1,
    framing: 'side-floor',
    description: 'Low Lunge, Crescent Lunge, Seated Forward Fold, Butterfly, Bridge.',
  },
}

function buildCatalog(): Record<ActivityKey, CatalogEntry> {
  const catalog = {} as Record<ActivityKey, CatalogEntry>
  for (const [id, input] of Object.entries(GAMES) as [GameId, EntryInput][]) {
    catalog[`game:${id}`] = entry(`game:${id}`, input)
  }
  for (const [id, input] of Object.entries(EXERCISES) as [ExerciseId, EntryInput][]) {
    catalog[`exercise:${id}`] = entry(`exercise:${id}`, input)
  }
  for (const [id, input] of Object.entries(WORKOUTS) as [WorkoutId, EntryInput][]) {
    catalog[`workout:${id}`] = entry(`workout:${id}`, input)
  }
  for (const pose of Object.keys(POSE_TITLES) as YogaPoseId[]) {
    catalog[`pose:${pose}`] = poseEntry(pose)
  }
  for (const [id, input] of Object.entries(FLOWS) as [FlowSessionId, EntryInput][]) {
    catalog[`flow:${id}`] = entry(`flow:${id}`, input)
  }
  catalog['party:nest-party'] = entry('party:nest-party', {
    title: 'Nest Party',
    family: 'party',
    scoreKind: 'match',
    better: 'higher',
    combine: 'sum',
    minutes: 8,
    intensity: 'moderate',
    level: 'beginner',
    players: 2,
    framing: 'full-body',
    description: 'Seeded party match of arcade rounds with stars and a podium finish.',
  })
  return catalog
}

export const ACTIVITY_CATALOG: Readonly<Record<ActivityKey, CatalogEntry>> = buildCatalog()

export const ACTIVITY_KEYS = Object.keys(ACTIVITY_CATALOG) as ActivityKey[]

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

export function isActivityKey(value: string): value is ActivityKey {
  return Object.prototype.hasOwnProperty.call(ACTIVITY_CATALOG, value)
}
