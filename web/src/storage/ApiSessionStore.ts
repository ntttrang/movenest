import {
  SessionResultSchema,
  type SessionResult,
} from '@movenest/shared'
import type { SaveSessionOptions, SessionStore } from './types'

export type TokenProvider = () => Promise<string | null>

/**
 * SessionStore backed by the MoveNest HTTP API.
 * Token is fetched per request so Cognito refresh stays outside this class.
 */
export class ApiSessionStore implements SessionStore {
  constructor(
    private readonly baseUrl: string,
    private readonly getToken: TokenProvider,
  ) {}

  private async headers(): Promise<HeadersInit> {
    const token = await this.getToken()
    if (!token) throw new Error('Not signed in')
    return {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    }
  }

  async save(session: SessionResult, opts?: SaveSessionOptions): Promise<void> {
    const res = await fetch(`${this.baseUrl}/sessions`, {
      method: 'POST',
      headers: await this.headers(),
      body: JSON.stringify(session),
      keepalive: opts?.keepalive === true,
    })
    if (!res.ok) {
      throw new Error(`Save session failed: ${res.status} ${await res.text()}`)
    }
  }

  async list(opts?: { playerId?: string; limit?: number }): Promise<SessionResult[]> {
    const params = new URLSearchParams()
    if (opts?.playerId) params.set('playerId', opts.playerId)
    if (opts?.limit) params.set('limit', String(opts.limit))
    const qs = params.toString()
    const res = await fetch(
      `${this.baseUrl}/sessions${qs ? `?${qs}` : ''}`,
      { headers: await this.headers() },
    )
    if (!res.ok) {
      throw new Error(`List sessions failed: ${res.status}`)
    }
    const data = (await res.json()) as { sessions: unknown[] }
    return (data.sessions ?? [])
      .map((s) => SessionResultSchema.safeParse(s))
      .filter((r) => r.success)
      .map((r) => r.data as SessionResult)
  }

  async get(id: string): Promise<SessionResult | null> {
    const sessions = await this.list({ limit: 200 })
    return sessions.find((s) => s.id === id) ?? null
  }

  async clear(): Promise<void> {
    throw new Error('Clear is not supported for cloud sessions')
  }
}
