import { randomInt } from 'node:crypto'
import {
  activityKey,
  activityRankRules,
  familyPk,
  jobSk,
  matchSk,
  playerSk,
  quotaSk,
  sessionSk,
  ulid,
  ulidLowerBound,
  MATCH_PREFIX,
  PLAYER_PREFIX,
  SESSION_PREFIX,
  type ActivityKey,
  type FamilyId,
  type JobId,
  type MatchId,
  type MatchRecord,
  type Player,
  type PlayerId,
  type Score,
  type SessionId,
  type SessionResult,
} from '@movenest/shared'
import type { CoachJob } from './jobs.js'

export interface RepoItem {
  PK: string
  SK: string
  entity: string
  [key: string]: unknown
}

/** Sort-key range: a prefix, or an inclusive [from, to] pair. */
export type SkRange = { prefix: string } | { from: string; to: string }

/**
 * The four table operations MoveNest needs. DynamoDB implements it in
 * dynamoStore.ts; InMemoryDocumentStore implements it for tests and evals.
 */
export interface DocumentStore {
  get(pk: string, sk: string): Promise<RepoItem | null>
  /** With condition 'absent', returns 'exists' instead of overwriting. */
  put(item: RepoItem, condition?: 'absent'): Promise<'ok' | 'exists'>
  /** Items in the range, newest (highest SK) first, all pages up to limit. */
  query(pk: string, range: SkRange, limit?: number): Promise<RepoItem[]>
  /** Atomically increments a counter unless it already reached max. */
  addQuota(pk: string, sk: string, max: number, ttlEpochSec: number): Promise<boolean>
}

export class InMemoryDocumentStore implements DocumentStore {
  private readonly items = new Map<string, RepoItem>()

  async get(pk: string, sk: string): Promise<RepoItem | null> {
    const item = this.items.get(`${pk}|${sk}`)
    return item ? structuredClone(item) : null
  }

  async put(item: RepoItem, condition?: 'absent'): Promise<'ok' | 'exists'> {
    const key = `${item.PK}|${item.SK}`
    if (condition === 'absent' && this.items.has(key)) return 'exists'
    this.items.set(key, structuredClone(item))
    return 'ok'
  }

  async query(pk: string, range: SkRange, limit?: number): Promise<RepoItem[]> {
    const inRange = (sk: string) =>
      'prefix' in range
        ? sk.startsWith(range.prefix)
        : sk >= range.from && sk <= range.to
    const matches = [...this.items.values()]
      .filter((i) => i.PK === pk && inRange(i.SK))
      .sort((a, b) => (a.SK < b.SK ? 1 : a.SK > b.SK ? -1 : 0))
      .map((i) => structuredClone(i))
    return limit === undefined ? matches : matches.slice(0, limit)
  }

  async addQuota(pk: string, sk: string, max: number, ttlEpochSec: number): Promise<boolean> {
    const key = `${pk}|${sk}`
    const count = Number(this.items.get(key)?.count ?? 0)
    if (count >= max) return false
    this.items.set(key, { PK: pk, SK: sk, entity: 'quota', count: count + 1, ttl: ttlEpochSec })
    return true
  }
}

/** Upper bound for SESSION# sort keys: '~' sorts after every ULID character. */
const SESSION_SK_MAX = `${SESSION_PREFIX}~`
/** Cap on sessions read for one family request (filters run in Lambda, no GSI). */
const MAX_SESSIONS_SCANNED = 1000
const QUOTA_TTL_SECONDS = 48 * 60 * 60
const PAIR_TTL_MS = 10 * 60 * 1000
const PAIR_SK = 'META'

export type PairFailure = 'missing' | 'expired' | 'used' | 'no_offer'

function pairPk(code: string): string {
  return `PAIR#${code}`
}

export interface ListSessionsOptions {
  playerId?: PlayerId
  /** Only sessions whose ULID id is at or after this time. */
  sinceMs?: number
  limit?: number
}

/**
 * Family-scoped data access. Every method takes the caller's familyId, which
 * the api derives from the JWT `sub` and never from a request body.
 */
export class FamilyRepository {
  private readonly store: DocumentStore

  constructor(store: DocumentStore) {
    this.store = store
  }

  async savePlayer(familyId: FamilyId, player: Player): Promise<void> {
    await this.store.put({
      PK: familyPk(familyId),
      SK: playerSk(player.id),
      entity: 'player',
      ...player,
    })
  }

  async listPlayers(familyId: FamilyId): Promise<Player[]> {
    const items = await this.store.query(familyPk(familyId), { prefix: PLAYER_PREFIX })
    return items.map(stripKeys<Player>)
  }

  async getPlayer(familyId: FamilyId, playerId: PlayerId): Promise<Player | null> {
    const item = await this.store.get(familyPk(familyId), playerSk(playerId))
    return item ? stripKeys<Player>(item) : null
  }

  /** Idempotent by session id: a retry returns the session stored first. */
  async saveSession(
    familyId: FamilyId,
    session: SessionResult,
  ): Promise<{ created: boolean; session: SessionResult }> {
    const result = await this.store.put(
      { PK: familyPk(familyId), SK: sessionSk(session.id), entity: 'session', ...session },
      'absent',
    )
    if (result === 'ok') {
      await this.bumpActivityStat(familyId, session)
      return { created: true, session }
    }
    const existing = await this.getSession(familyId, session.id)
    return { created: false, session: existing ?? session }
  }

  async listSessions(
    familyId: FamilyId,
    opts: ListSessionsOptions = {},
  ): Promise<SessionResult[]> {
    const range: SkRange =
      opts.sinceMs === undefined
        ? { prefix: SESSION_PREFIX }
        : { from: sessionSk(ulidLowerBound(opts.sinceMs) as SessionId), to: SESSION_SK_MAX }
    const filtering = opts.playerId !== undefined
    const items = await this.store.query(
      familyPk(familyId),
      range,
      filtering ? MAX_SESSIONS_SCANNED : (opts.limit ?? MAX_SESSIONS_SCANNED),
    )
    const sessions = items
      .map(stripKeys<SessionResult>)
      .filter((s) => !filtering || s.playerId === opts.playerId)
    return opts.limit === undefined ? sessions : sessions.slice(0, opts.limit)
  }

  async getSession(familyId: FamilyId, sessionId: SessionId): Promise<SessionResult | null> {
    const item = await this.store.get(familyPk(familyId), sessionSk(sessionId))
    return item ? stripKeys<SessionResult>(item) : null
  }

  /** Attaches the deterministic S3 recording key after a presigned URL is issued. */
  async attachRecordingKey(
    familyId: FamilyId,
    sessionId: SessionId,
    recordingKey: string,
  ): Promise<SessionResult | null> {
    const existing = await this.getSession(familyId, sessionId)
    if (!existing) return null
    const session: SessionResult = { ...existing, recordingKey }
    await this.store.put({
      PK: familyPk(familyId),
      SK: sessionSk(sessionId),
      entity: 'session',
      ...session,
    })
    return session
  }

  async saveJob(familyId: FamilyId, job: CoachJob): Promise<void> {
    await this.store.put(jobItem(familyId, job), 'absent')
  }

  async getJob(familyId: FamilyId, jobId: JobId): Promise<CoachJob | null> {
    const item = await this.store.get(familyPk(familyId), jobSk(jobId))
    return item ? stripKeys<CoachJob>(item) : null
  }

  async updateJob(familyId: FamilyId, job: CoachJob): Promise<void> {
    await this.store.put(jobItem(familyId, job))
  }

  /** Idempotent by match id. A retry returns the match stored first. */
  async saveMatch(
    familyId: FamilyId,
    match: MatchRecord,
  ): Promise<{ created: boolean; match: MatchRecord }> {
    const result = await this.store.put(
      { PK: familyPk(familyId), SK: matchSk(match.id), entity: 'match', ...match },
      'absent',
    )
    if (result === 'ok') return { created: true, match }
    const existing = await this.getMatch(familyId, match.id)
    return { created: false, match: existing ?? match }
  }

  async getMatch(familyId: FamilyId, matchId: MatchId): Promise<MatchRecord | null> {
    const item = await this.store.get(familyPk(familyId), matchSk(matchId))
    return item ? stripKeys<MatchRecord>(item) : null
  }

  async listMatches(
    familyId: FamilyId,
    opts: { playerId?: PlayerId; limit?: number } = {},
  ): Promise<MatchRecord[]> {
    const items = await this.store.query(
      familyPk(familyId),
      { prefix: MATCH_PREFIX },
      opts.playerId ? undefined : opts.limit,
    )
    let matches = items.map(stripKeys<MatchRecord>)
    if (opts.playerId) matches = matches.filter((m) => m.players.includes(opts.playerId!))
    return opts.limit === undefined ? matches : matches.slice(0, opts.limit)
  }

  /** One perf beacon per session. A second call in the TTL window is refused. */
  async tryConsumeBeacon(familyId: FamilyId, sessionId: string): Promise<boolean> {
    const ttl = Math.floor(Date.now() / 1000) + QUOTA_TTL_SECONDS
    return this.store.addQuota(familyPk(familyId), `TEL#${sessionId}`, 1, ttl)
  }

  async listActivityStats(
    familyId: FamilyId,
    key: ActivityKey,
  ): Promise<Array<{ playerId: PlayerId; value: number; sessions: number }>> {
    const items = await this.store.query(familyPk(familyId), { prefix: 'STAT#' })
    return items
      .filter((item) => item.activityKey === key)
      .map((item) => ({
        playerId: item.playerId as PlayerId,
        value: item.combine === 'sum' ? Number(item.total) : Number(item.best),
        sessions: Number(item.count),
      }))
  }

  private async bumpActivityStat(familyId: FamilyId, session: SessionResult): Promise<void> {
    const key = activityKey(session.activity)
    const rules = activityRankRules(key)
    const value = statValue(session.score)
    const sk = `STAT#${session.playerId}#${key}`
    const existing = await this.store.get(familyPk(familyId), sk)
    const count = Number(existing?.count ?? 0) + 1
    const total = Number(existing?.total ?? 0) + value
    const previous = existing ? Number(existing.best) : value
    const best = rules.better === 'lower' ? Math.min(previous, value) : Math.max(previous, value)
    await this.store.put({
      PK: familyPk(familyId),
      SK: sk,
      entity: 'stat',
      playerId: session.playerId,
      activityKey: key,
      count,
      total,
      best,
      combine: rules.combine,
    })
  }

  /** Counts one coach request against the family's daily limit; false once spent. */
  async tryConsumeQuota(familyId: FamilyId, day: string, max: number): Promise<boolean> {
    const ttl = Math.floor(Date.now() / 1000) + QUOTA_TTL_SECONDS
    return this.store.addQuota(familyPk(familyId), quotaSk(day), max, ttl)
  }

  /**
   * Phone Cam pairing lives on `PAIR#<code>`, never on the family partition.
   * The code is six digits, single-use, and unreadable after 10 minutes.
   */
  async createPair(familyId: FamilyId, nowMs: number): Promise<{ code: string; pairId: string }> {
    const expiresAtMs = nowMs + PAIR_TTL_MS
    for (let attempt = 0; attempt < 8; attempt++) {
      const code = randomInt(0, 1_000_000).toString().padStart(6, '0')
      const pairId = ulid(nowMs + attempt)
      const wrote = await this.store.put(
        {
          PK: pairPk(code),
          SK: PAIR_SK,
          entity: 'pair',
          pairId,
          familyId,
          createdAtMs: nowMs,
          expiresAtMs,
          ttl: Math.floor(expiresAtMs / 1000),
        },
        'absent',
      )
      if (wrote === 'ok') return { code, pairId }
    }
    throw new Error('pair_code_exhausted')
  }

  async putPairOffer(code: string, sdp: string, nowMs: number): Promise<'ok' | PairFailure> {
    const loaded = await this.loadPair(code, nowMs)
    if (typeof loaded === 'string') return loaded
    if (loaded.offer || loaded.answer) return 'used'
    await this.store.put({ ...loaded, offer: sdp })
    return 'ok'
  }

  async getPairOffer(code: string, nowMs: number): Promise<{ sdp: string | null } | PairFailure> {
    const loaded = await this.loadPair(code, nowMs)
    if (typeof loaded === 'string') return loaded
    return { sdp: typeof loaded.offer === 'string' ? loaded.offer : null }
  }

  async putPairAnswer(code: string, sdp: string, nowMs: number): Promise<'ok' | PairFailure> {
    const loaded = await this.loadPair(code, nowMs)
    if (typeof loaded === 'string') return loaded
    if (!loaded.offer) return 'no_offer'
    if (loaded.answer) return 'used'
    await this.store.put({ ...loaded, answer: sdp })
    return 'ok'
  }

  async getPairAnswer(code: string, nowMs: number): Promise<{ sdp: string | null } | PairFailure> {
    const loaded = await this.loadPair(code, nowMs)
    if (typeof loaded === 'string') return loaded
    return { sdp: typeof loaded.answer === 'string' ? loaded.answer : null }
  }

  private async loadPair(code: string, nowMs: number): Promise<RepoItem | PairFailure> {
    if (!/^\d{6}$/.test(code)) return 'missing'
    const item = await this.store.get(pairPk(code), PAIR_SK)
    if (!item) return 'missing'
    if (nowMs >= Number(item.expiresAtMs)) return 'expired'
    return item
  }
}

function jobItem(familyId: FamilyId, job: CoachJob): RepoItem {
  return { PK: familyPk(familyId), SK: jobSk(job.jobId), entity: 'job', ...job }
}

/** Items are written only by this repository, so their shape is trusted. */
function statValue(score: Score): number {
  switch (score.kind) {
    case 'reps':
      return score.reps
    case 'points':
      return score.points
    case 'hold':
      return score.bestHoldMs
    case 'time':
      return score.ms
    case 'workout':
      return score.formScore
    case 'flow':
      return score.avgMatch
    case 'match':
      return score.stars
  }
}

function stripKeys<T>(item: RepoItem): T {
  const { PK: _pk, SK: _sk, entity: _entity, ...rest } = item
  return rest as T
}
