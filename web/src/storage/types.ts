import type { SessionResult } from '@movenest/shared'

/**
 * Storage seam for day-1 local sessions and the day-2+ API backend.
 * Implementations: LocalSessionStore (guest), ApiSessionStore (signed in).
 */
export interface SaveSessionOptions {
  /** Use fetch keepalive on unload so cloud saves are not cancelled. */
  keepalive?: boolean
}

export interface SessionStore {
  save(session: SessionResult, opts?: SaveSessionOptions): Promise<void>
  list(opts?: { playerId?: string; limit?: number }): Promise<SessionResult[]>
  get(id: string): Promise<SessionResult | null>
  clear(): Promise<void>
}

/** @deprecated Use SessionResult from @movenest/shared. Kept for v1 migration. */
export interface LegacySessionRecord {
  id: string
  player: string
  exercise: 'squat'
  reps: number
  startedAt: string
  endedAt: string
  landmarksSample?: Array<{
    t: number
    poses: Array<Array<{ x: number; y: number; z?: number; visibility?: number }>>
  }>
}
