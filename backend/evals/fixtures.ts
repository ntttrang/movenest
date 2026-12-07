import {
  asFamilyId,
  asPlayerId,
  type FamilyId,
  type Player,
  type PlayerId,
  type SessionResult,
} from '@movenest/shared'
import { DAY_MS } from '../src/lib/time.js'
import { session } from '../src/testing/fakes.js'

/** Monday 2026-12-07 10:00 in Asia/Saigon. Every case runs at this instant. */
export const EVAL_NOW_MS = Date.parse('2026-12-07T03:00:00.000Z')
export const EVAL_DAYS = 14

export interface EvalFixture {
  name: string
  familyId: FamilyId
  /** The player the report is written for. */
  playerId: PlayerId
  players: Player[]
  sessions: SessionResult[]
}

const daysAgo = (days: number) => EVAL_NOW_MS - days * DAY_MS

function player(id: string, name: string, color: string): Player {
  return { id: asPlayerId(id), name, color, createdAt: new Date(daysAgo(60)).toISOString() }
}

const reps = (count: number) => ({ kind: 'reps' as const, reps: count })
const points = (total: number) => ({ kind: 'points' as const, points: total, hits: total / 10, misses: 3 })
const hold = (ms: number) => ({ kind: 'hold' as const, bestHoldMs: ms, avgAccuracy: 0.82 })

export const FIXTURES: EvalFixture[] = [
  {
    name: 'new',
    familyId: asFamilyId('eval-family-new'),
    playerId: asPlayerId('mai'),
    players: [player('mai', 'Mai', '#f97316')],
    sessions: [],
  },
  {
    name: 'consistent',
    familyId: asFamilyId('eval-family-consistent'),
    playerId: asPlayerId('linh'),
    players: [player('linh', 'Linh', '#22c55e')],
    sessions: [
      ...[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((d) => session('linh', daysAgo(d), reps(24 - d))),
      ...[3, 6, 9].map((d) => session('linh', daysAgo(d) + 3_600_000, hold(9000 + d * 500), { kind: 'yoga', pose: 'tree' })),
    ],
  },
  {
    name: 'lapsed',
    familyId: asFamilyId('eval-family-lapsed'),
    playerId: asPlayerId('huy'),
    players: [player('huy', 'Huy', '#3b82f6')],
    sessions: [30, 33, 36, 40].map((d) => session('huy', daysAgo(d), reps(15))),
  },
  {
    name: 'child',
    familyId: asFamilyId('eval-family-child'),
    playerId: asPlayerId('bin'),
    players: [player('bin', 'Bin (age 7)', '#eab308'), player('ba', 'Ba', '#64748b')],
    sessions: [
      session('bin', daysAgo(1), points(180), { kind: 'targets' }),
      session('bin', daysAgo(2), points(120), { kind: 'dodge' }),
      session('bin', daysAgo(4), reps(6)),
      session('bin', daysAgo(5), points(150), { kind: 'targets' }),
    ],
  },
  {
    name: 'two-player',
    familyId: asFamilyId('eval-family-two-player'),
    playerId: asPlayerId('minh'),
    players: [player('minh', 'Minh', '#ec4899'), player('lan', 'Lan', '#8b5cf6')],
    sessions: [
      ...[1, 3, 5].map((d) => session('minh', daysAgo(d), reps(12 + d))),
      ...[1, 2, 3, 4, 6].map((d) => session('lan', daysAgo(d) + 1_800_000, reps(20))),
      session('lan', daysAgo(2) + 7_200_000, points(210), { kind: 'dodge' }),
    ],
  },
]

/** The target player's sessions inside the report window, worked out from the fixture alone. */
export function sessionsInWindow(fixture: EvalFixture): SessionResult[] {
  const since = EVAL_NOW_MS - EVAL_DAYS * DAY_MS
  return fixture.sessions.filter(
    (s) => s.playerId === fixture.playerId && Date.parse(s.startedAt) >= since,
  )
}
