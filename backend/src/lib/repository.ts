import {
  familyPk,
  jobSk,
  playerSk,
  quotaSk,
  sessionSk,
  PLAYER_PREFIX,
  SESSION_PREFIX,
  type FamilyId,
  type Job,
  type JobId,
  type Player,
  type PlayerId,
  type SessionId,
  type SessionResult,
} from '@movenest/shared'

export interface RepoItem {
  PK: string
  SK: string
  entity: string
  [key: string]: unknown
}

/** Minimal DynamoDB document surface so tests can inject an in-memory fake. */
export interface DocumentStore {
  get(pk: string, sk: string): Promise<RepoItem | null>
  put(item: RepoItem, condition?: 'attribute_not_exists(SK)'): Promise<'ok' | 'exists'>
  queryPrefix(pk: string, skPrefix: string): Promise<RepoItem[]>
  update(item: RepoItem): Promise<void>
  addQuota(pk: string, sk: string, max: number, ttlEpochSec: number): Promise<boolean>
}

export class InMemoryDocumentStore implements DocumentStore {
  private readonly items = new Map<string, RepoItem>()
  private key(pk: string, sk: string) {
    return `${pk}||${sk}`
  }

  async get(pk: string, sk: string) {
    return this.items.get(this.key(pk, sk)) ?? null
  }

  async put(item: RepoItem, condition?: 'attribute_not_exists(SK)') {
    const k = this.key(item.PK, item.SK)
    if (condition && this.items.has(k)) return 'exists'
    this.items.set(k, { ...item })
    return 'ok'
  }

  async queryPrefix(pk: string, skPrefix: string) {
    return [...this.items.values()]
      .filter((i) => i.PK === pk && i.SK.startsWith(skPrefix))
      .sort((a, b) => (a.SK < b.SK ? 1 : -1))
  }

  async update(item: RepoItem) {
    this.items.set(this.key(item.PK, item.SK), { ...item })
  }

  async addQuota(pk: string, sk: string, max: number, ttlEpochSec: number) {
    const k = this.key(pk, sk)
    const current = this.items.get(k)
    const count = typeof current?.count === 'number' ? current.count : 0
    if (count >= max) return false
    this.items.set(k, {
      PK: pk,
      SK: sk,
      entity: 'quota',
      count: count + 1,
      ttl: ttlEpochSec,
    })
    return true
  }
}

export class FamilyRepository {
  constructor(private readonly store: DocumentStore) {}

  async savePlayer(familyId: FamilyId, player: Player): Promise<void> {
    await this.store.put({
      PK: familyPk(familyId),
      SK: playerSk(player.id),
      entity: 'player',
      ...player,
    })
  }

  async listPlayers(familyId: FamilyId): Promise<Player[]> {
    const items = await this.store.queryPrefix(familyPk(familyId), PLAYER_PREFIX)
    return items.map((i) => ({
      id: i.id as PlayerId,
      name: String(i.name),
      color: String(i.color),
      createdAt: String(i.createdAt),
    }))
  }

  async saveSession(
    familyId: FamilyId,
    session: SessionResult,
  ): Promise<'created' | 'exists'> {
    const result = await this.store.put(
      {
        PK: familyPk(familyId),
        SK: sessionSk(session.id),
        entity: 'session',
        ...session,
      },
      'attribute_not_exists(SK)',
    )
    return result === 'exists' ? 'exists' : 'created'
  }

  async listSessions(
    familyId: FamilyId,
    opts?: { playerId?: PlayerId; limit?: number },
  ): Promise<SessionResult[]> {
    let items = await this.store.queryPrefix(familyPk(familyId), SESSION_PREFIX)
    let sessions = items.map((i) => itemToSession(i))
    if (opts?.playerId) {
      sessions = sessions.filter((s) => s.playerId === opts.playerId)
    }
    if (opts?.limit) sessions = sessions.slice(0, opts.limit)
    return sessions
  }

  async getSession(
    familyId: FamilyId,
    sessionId: SessionId,
  ): Promise<SessionResult | null> {
    const item = await this.store.get(familyPk(familyId), sessionSk(sessionId))
    return item ? itemToSession(item) : null
  }

  async saveJob<T>(familyId: FamilyId, job: Job<T>): Promise<void> {
    await this.store.put({
      PK: familyPk(familyId),
      SK: jobSk(job.jobId),
      entity: 'job',
      ...job,
    })
  }

  async getJob<T>(familyId: FamilyId, jobId: JobId): Promise<Job<T> | null> {
    const item = await this.store.get(familyPk(familyId), jobSk(jobId))
    if (!item) return null
    return item as unknown as Job<T>
  }

  async updateJob<T>(familyId: FamilyId, job: Job<T>): Promise<void> {
    await this.store.update({
      PK: familyPk(familyId),
      SK: jobSk(job.jobId),
      entity: 'job',
      ...job,
    })
  }

  async tryConsumeQuota(
    familyId: FamilyId,
    day: string,
    max: number,
  ): Promise<boolean> {
    const ttl = Math.floor(Date.now() / 1000) + 60 * 60 * 48
    return this.store.addQuota(familyPk(familyId), quotaSk(day), max, ttl)
  }
}

function itemToSession(i: RepoItem): SessionResult {
  return {
    id: i.id as SessionId,
    playerId: i.playerId as PlayerId,
    activity: i.activity as SessionResult['activity'],
    score: i.score as SessionResult['score'],
    startedAt: String(i.startedAt),
    endedAt: String(i.endedAt),
    recordingKey:
      typeof i.recordingKey === 'string' ? i.recordingKey : undefined,
  }
}
