import type { SessionRecord, SessionStore } from './types'

const DEFAULT_KEY = 'movenest.sessions.v1'

export class LocalStorageSessionStore implements SessionStore {
  private readonly key: string

  constructor(key = DEFAULT_KEY) {
    this.key = key
  }

  private readAll(): SessionRecord[] {
    try {
      const raw = localStorage.getItem(this.key)
      if (!raw) return []
      const parsed = JSON.parse(raw) as SessionRecord[]
      return Array.isArray(parsed) ? parsed : []
    } catch {
      return []
    }
  }

  private writeAll(sessions: SessionRecord[]): void {
    localStorage.setItem(this.key, JSON.stringify(sessions))
  }

  async save(session: SessionRecord): Promise<void> {
    const sessions = this.readAll().filter((s) => s.id !== session.id)
    sessions.push(session)
    this.writeAll(sessions)
  }

  async list(): Promise<SessionRecord[]> {
    return this.readAll().sort((a, b) => b.startedAt.localeCompare(a.startedAt))
  }

  async get(id: string): Promise<SessionRecord | null> {
    return this.readAll().find((s) => s.id === id) ?? null
  }

  async clear(): Promise<void> {
    localStorage.removeItem(this.key)
  }
}

/** In-memory store for tests and non-browser environments. */
export class MemorySessionStore implements SessionStore {
  private sessions = new Map<string, SessionRecord>()

  async save(session: SessionRecord): Promise<void> {
    this.sessions.set(session.id, session)
  }

  async list(): Promise<SessionRecord[]> {
    return [...this.sessions.values()].sort((a, b) =>
      b.startedAt.localeCompare(a.startedAt),
    )
  }

  async get(id: string): Promise<SessionRecord | null> {
    return this.sessions.get(id) ?? null
  }

  async clear(): Promise<void> {
    this.sessions.clear()
  }
}
