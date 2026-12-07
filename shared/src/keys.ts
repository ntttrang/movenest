import type { FamilyId, JobId, MatchId, PlayerId, SessionId } from './ids.js'

/** DynamoDB single-table key helpers. PK is always FAMILY#<familyId>. */
export function familyPk(familyId: FamilyId): string {
  return `FAMILY#${familyId}`
}

export function playerSk(playerId: PlayerId): string {
  return `PLAYER#${playerId}`
}

export function sessionSk(sessionId: SessionId): string {
  return `SESSION#${sessionId}`
}

export function jobSk(jobId: JobId): string {
  return `JOB#${jobId}`
}

export function quotaSk(day: string): string {
  return `QUOTA#${day}`
}

export function matchSk(matchId: MatchId): string {
  return `MATCH#${matchId}`
}

export const PLAYER_PREFIX = 'PLAYER#'
export const SESSION_PREFIX = 'SESSION#'
export const JOB_PREFIX = 'JOB#'
export const MATCH_PREFIX = 'MATCH#'
