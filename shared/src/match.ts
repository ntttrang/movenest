import { z } from 'zod'
import { isActivityKey, type ActivityKey } from './catalog.js'
import type { MatchId, PlayerId } from './ids.js'

export type MatchWinner = '0' | '1' | 'tie'

export interface MatchRound {
  key: ActivityKey
  winner: MatchWinner
  scores: number[]
}

/** Nest Party result stored as MATCH#<id> under the family partition. */
export interface MatchRecord {
  id: MatchId
  players: PlayerId[]
  rounds: MatchRound[]
  winner: MatchWinner
  seed: number
  createdAt: string
}

export const MatchRoundSchema = z.object({
  key: z.string().refine(isActivityKey, 'unknown activity'),
  winner: z.enum(['0', '1', 'tie']),
  scores: z.array(z.number().int()).min(1).max(2),
})

export const MatchRecordSchema = z.object({
  id: z.string().min(1),
  players: z.array(z.string().min(1)).min(1).max(2),
  rounds: z.array(MatchRoundSchema).min(1).max(9),
  winner: z.enum(['0', '1', 'tie']),
  seed: z.number().int().nonnegative(),
  createdAt: z.string().datetime(),
})
