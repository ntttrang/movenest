import {
  asFamilyId,
  asPlayerId,
  asSessionId,
  type SessionResult,
} from '@movenest/shared'

export interface EvalFixture {
  name: string
  familyId: string
  playerId: string
  sessions: SessionResult[]
}

function squat(id: string, player: string, day: string, reps: number): SessionResult {
  return {
    id: asSessionId(id),
    playerId: asPlayerId(player),
    activity: { kind: 'squat' },
    score: { kind: 'reps', reps },
    startedAt: `${day}T10:00:00.000Z`,
    endedAt: `${day}T10:10:00.000Z`,
  }
}

export const FIXTURES: EvalFixture[] = [
  {
    name: 'new',
    familyId: asFamilyId('fam-new'),
    playerId: 'player-1',
    sessions: [],
  },
  {
    name: 'consistent',
    familyId: asFamilyId('fam-consistent'),
    playerId: 'player-1',
    sessions: [
      squat('c1', 'player-1', '2026-12-01', 10),
      squat('c2', 'player-1', '2026-12-02', 12),
      squat('c3', 'player-1', '2026-12-03', 11),
      squat('c4', 'player-1', '2026-12-04', 14),
    ],
  },
  {
    name: 'lapsed',
    familyId: asFamilyId('fam-lapsed'),
    playerId: 'player-1',
    sessions: [squat('l1', 'player-1', '2026-11-01', 8)],
  },
  {
    name: 'child',
    familyId: asFamilyId('fam-child'),
    playerId: 'player-kid',
    sessions: [
      squat('k1', 'player-kid', '2026-12-05', 5),
      squat('k2', 'player-kid', '2026-12-06', 6),
    ],
  },
  {
    name: 'two-player',
    familyId: asFamilyId('fam-two'),
    playerId: 'player-1',
    sessions: [
      squat('t1', 'player-1', '2026-12-05', 9),
      squat('t2', 'player-2', '2026-12-05', 7),
    ],
  },
]
