import {
  SessionResultSchema,
  asPlayerId,
  asSessionId,
  type SessionResult,
  ulid,
} from '@movenest/shared'
import type { LegacySessionRecord, SaveSessionOptions, SessionStore } from './types'

const V2_KEY = 'movenest.sessions.v2'
const V1_KEY = 'movenest.sessions.v1'

function migrateV1(raw: string): SessionResult[] {
  try {
    const parsed = JSON.parse(raw) as LegacySessionRecord[]
    if (!Array.isArray(parsed)) return []
    return parsed.map((s) => ({
      id: asSessionId(s.id || ulid()),
      playerId: asPlayerId(s.player?.startsWith('player-') ? s.player : `player-${s.player || '1'}`),
      activity: { kind: 'squat' as const },
      score: { kind: 'reps' as const, reps: s.reps ?? 0 },
      startedAt: s.startedAt,
      endedAt: s.endedAt,
    }))
  } catch {
    return []
  }
}

/** Accept stored v1 and v2 SessionResult shapes; drop corrupt rows. */
function parseStoredSessions(raw: string): SessionResult[] {
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    const sessions: SessionResult[] = []
    for (const item of parsed) {
      const result = SessionResultSchema.safeParse(item)
      if (result.success) sessions.push(result.data as SessionResult)
    }
    return sessions
  } catch {
    return []
  }
}

export class LocalSessionStore implements SessionStore {
  private readonly key: string

  constructor(key = V2_KEY) {
    this.key = key
  }

  private readAll(): SessionResult[] {
    try {
      const raw = localStorage.getItem(this.key)
      if (raw) return parseStoredSessions(raw)
      const v1 = localStorage.getItem(V1_KEY)
      if (v1) {
        const migrated = migrateV1(v1)
        this.writeAll(migrated)
        localStorage.removeItem(V1_KEY)
        return migrated
      }
      return []
    } catch {
      return []
    }
  }

  private writeAll(sessions: SessionResult[]): void {
    localStorage.setItem(this.key, JSON.stringify(sessions))
  }

  async save(session: SessionResult, _opts?: SaveSessionOptions): Promise<void> {
    const sessions = this.readAll().filter((s) => s.id !== session.id)
    sessions.push(session)
    this.writeAll(sessions)
  }

  async list(opts?: { playerId?: string; limit?: number }): Promise<SessionResult[]> {
    let sessions = this.readAll().sort((a, b) =>
      b.startedAt.localeCompare(a.startedAt),
    )
    if (opts?.playerId) {
      sessions = sessions.filter((s) => s.playerId === opts.playerId)
    }
    if (opts?.limit) {
      sessions = sessions.slice(0, opts.limit)
    }
    return sessions
  }

  async get(id: string): Promise<SessionResult | null> {
    return this.readAll().find((s) => s.id === id) ?? null
  }

  async clear(): Promise<void> {
    localStorage.removeItem(this.key)
  }
}

/** In-memory store for tests. */
export class MemorySessionStore implements SessionStore {
  private sessions = new Map<string, SessionResult>()

  async save(session: SessionResult, _opts?: SaveSessionOptions): Promise<void> {
    this.sessions.set(session.id, session)
  }

  async list(opts?: { playerId?: string; limit?: number }): Promise<SessionResult[]> {
    let sessions = [...this.sessions.values()].sort((a, b) =>
      b.startedAt.localeCompare(a.startedAt),
    )
    if (opts?.playerId) {
      sessions = sessions.filter((s) => s.playerId === opts.playerId)
    }
    if (opts?.limit) {
      sessions = sessions.slice(0, opts.limit)
    }
    return sessions
  }

  async get(id: string): Promise<SessionResult | null> {
    return this.sessions.get(id) ?? null
  }

  async clear(): Promise<void> {
    this.sessions.clear()
  }
}
