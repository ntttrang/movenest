import {
  activityFromKey,
  asMatchId,
  asPlayerId,
  asSessionId,
  ulid,
  type ActivityKey,
  type MatchRecord,
  type SessionResult,
} from '@movenest/shared'
import {
  planPartyRounds,
  partyMarathon,
  partyPool,
  clampPartyRounds,
  PARTY_ROUND_MS,
  marathonAvailable,
} from '../activities/party/plan'
import { saveLocalMatch } from '../activities/party/localMatches'
import { matchWinner, scoreValue, starsForScores } from '../activities/party/kit/scoring'
import type { ActivityEvent } from '../engine/activity'
import { createActivityRuntime, type PoseLike, type RunHandle, type RunView } from '../engine/runtime'
import type { SlotInfo } from '../engine/types'

export interface PartyController {
  onFrame(
    poses: readonly (readonly PoseLike[] | null)[],
    tMs: number,
    view?: RunView,
  ): void
  hud(): { label: string; primary: string; cue: string; color: string; detail?: string }[]
  destroy(): void
  readonly started: boolean
}

export interface PartyHost {
  root: HTMLElement
  slots: readonly SlotInfo[]
  rounds: number
  seed: number
  autoStart: boolean
  skipIntro: boolean
  onEvent?: (event: ActivityEvent) => void
  onSessions: (sessions: SessionResult[]) => Promise<void> | void
  onMatch?: (match: MatchRecord) => Promise<void> | void
}

export async function mountParty(host: PartyHost): Promise<PartyController> {
  const pool = partyPool()
  const marathon = partyMarathon()
  const roundCount0 = clampPartyRounds(host.rounds, pool.length)
  const rounds = planPartyRounds(host.seed, roundCount0, pool)
  const matchId = asMatchId(ulid())
  const runtime = createActivityRuntime()
  const overlay = document.createElement('div')
  overlay.className = 'party-overlay'
  overlay.innerHTML = `
    <div class="party-card" id="party-card">
      <p class="party-kicker">Tock's Nest Party</p>
      <h2 id="party-status">Pick a match</h2>
      <p id="party-rule" class="party-rule">3 or 5 rounds from the focused games, 30 seconds each. A tie shares the star. Marathon unlocks when nine games are visible again.</p>
      <div class="party-actions">
        <button type="button" id="party-rounds-3" class="btn">3 rounds</button>
        <button type="button" id="party-rounds-5" class="btn primary">5 rounds</button>
        <button type="button" id="party-rounds-9" class="btn" title="Nine party games, each once">9 marathon</button>
      </div>
      <button type="button" id="party-start" class="btn primary">Start</button>
    </div>
    <div id="party-podium" class="party-podium" hidden>
      <h2>Podium</h2>
      <ol id="party-podium-list"></ol>
    </div>
    <p id="cue-caption" class="cue-caption" aria-live="polite"></p>
  `
  host.root.append(overlay)
  const status = overlay.querySelector('#party-status') as HTMLElement
  const rule = overlay.querySelector('#party-rule') as HTMLElement
  const podium = overlay.querySelector('#party-podium') as HTMLElement
  const podiumList = overlay.querySelector('#party-podium-list') as HTMLOListElement
  const caption = overlay.querySelector('#cue-caption') as HTMLElement
  const startBtn = overlay.querySelector('#party-start') as HTMLButtonElement
  const marathonBtn = overlay.querySelector('#party-rounds-9') as HTMLButtonElement
  marathonBtn.disabled = !marathonAvailable(marathon.length)

  let roundCount = roundCount0
  let keys = rounds
  let started = host.autoStart
  let index = 0
  let run: RunHandle | null = null
  let loading = false
  let mode: 'pick' | 'play' | 'saving' | 'rest' | 'podium' = started ? 'play' : 'pick'
  let restUntil = 0
  let stars: [number, number] = [0, 0]
  const perRound: MatchRecord['rounds'] = []
  let roundStartedAt = new Date().toISOString()

  const setCount = (n: number) => {
    const nextPool = n === 9 ? marathon : pool
    roundCount = clampPartyRounds(n, nextPool.length)
    keys = planPartyRounds(host.seed, roundCount, nextPool)
    status.textContent = `${roundCount} rounds ready`
  }
  overlay.querySelector('#party-rounds-3')?.addEventListener('click', () => setCount(3))
  overlay.querySelector('#party-rounds-5')?.addEventListener('click', () => setCount(5))
  marathonBtn.addEventListener('click', () => {
    if (marathonBtn.disabled) return
    setCount(9)
  })
  startBtn.addEventListener('click', () => {
    const nextPool = roundCount === 9 ? marathon : pool
    keys = planPartyRounds(host.seed, roundCount, nextPool)
    started = true
    mode = 'play'
    startBtn.hidden = true
  })
  if (started) startBtn.hidden = true

  async function ensureRun(): Promise<void> {
    if (run || loading || mode !== 'play') return
    const key = keys[index]
    if (!key) return
    loading = true
    try {
      const def = await runtime.load(key)
      roundStartedAt = new Date().toISOString()
      status.textContent = `Round ${index + 1} of ${keys.length} · ${def.rules.title}`
      rule.textContent = def.rules.rule
      run = runtime.start(def, {
        seed: (host.seed + index * 17) >>> 0,
        slots: host.slots,
        difficulty: 'beginner',
        timeScale: 1,
        skipIntro: host.skipIntro,
        durationMs: PARTY_ROUND_MS,
        introMs: 2000,
        practiceMs: 3000,
        config: { durationMs: PARTY_ROUND_MS },
        onEvent: (event) => {
          if (event.type === 'cue' && event.speak) {
            caption.textContent = event.cue
            host.onEvent?.(event)
          } else {
            host.onEvent?.(event)
          }
        },
      })
    } finally {
      loading = false
    }
  }

  async function finishRound(tMs: number): Promise<void> {
    if (!run || mode !== 'play') return
    const finished = run
    run = null
    mode = 'saving'
    const outcome = finished.takeOutcome()
    const scores = host.slots.map((_, i) => scoreValue(outcome?.perSlot[i]?.score))
    const gained = starsForScores(scores)
    stars = [stars[0] + gained[0], stars[1] + gained[1]]
    const key = keys[index] ?? ('game:dumpling-catch' as ActivityKey)
    const winner = gained[0] === gained[1] ? 'tie' : gained[0] > gained[1] ? '0' : '1'
    perRound.push({ key, winner, scores })
    const endedAt = new Date().toISOString()
    const sessions: SessionResult[] = host.slots.map((slot, i) => ({
      id: asSessionId(ulid()),
      playerId: asPlayerId(slot.playerId),
      activity: activityFromKey(key),
      score: outcome?.perSlot[i]?.score ?? { kind: 'points', points: 0, hits: 0, misses: 0 },
      startedAt: roundStartedAt,
      endedAt,
      v: 2,
      catalogVersion: 1,
      context: {
        mode: host.slots.length > 1 ? 'versus' : 'solo',
        matchId,
        seed: host.seed,
        difficulty: 'beginner',
      },
    }))
    await host.onSessions(sessions)
    if (index + 1 >= keys.length) {
      mode = 'podium'
      const matchWinnerId = matchWinner(stars)
      const partySessions: SessionResult[] = host.slots.map((slot, i) => {
        const mine = stars[i] ?? 0
        const theirs = stars[i === 0 ? 1 : 0] ?? 0
        return {
          id: asSessionId(ulid()),
          playerId: asPlayerId(slot.playerId),
          activity: { kind: 'party' },
          score: {
            kind: 'match',
            won: mine >= theirs,
            stars: mine,
            rounds: keys.length,
          },
          startedAt: roundStartedAt,
          endedAt,
          v: 2,
          catalogVersion: 1,
          context: { mode: 'versus', matchId, seed: host.seed, difficulty: 'beginner' },
        }
      })
      await host.onSessions(partySessions)
      const match: MatchRecord = {
        id: matchId,
        players: host.slots.map((s) => asPlayerId(s.playerId)),
        rounds: perRound,
        winner: matchWinnerId,
        seed: host.seed,
        createdAt: endedAt,
      }
      saveLocalMatch(match)
      await host.onMatch?.(match)
      showPodium()
      return
    }
    mode = 'rest'
    restUntil = tMs + 800
    status.textContent = `Star to ${gained[0] === gained[1] ? 'both' : gained[0] > gained[1] ? host.slots[0]?.name : host.slots[1]?.name}`
  }

  function showPodium(): void {
    const order = host.slots
      .map((slot, i) => ({ slot, stars: stars[i] ?? 0 }))
      .sort((a, b) => b.stars - a.stars || a.slot.slot - b.slot.slot)
    podium.hidden = false
    podium.dataset.phase = 'podium'
    caption.textContent = ''
    status.textContent = 'Match over'
    podiumList.replaceChildren()
    for (const row of order) {
      const li = document.createElement('li')
      li.dataset.slot = String(row.slot.slot)
      li.textContent = `${row.slot.name} · ${row.stars} stars`
      podiumList.append(li)
    }
    overlay.querySelector('#party-card')?.setAttribute('hidden', '')
  }

  if (started) void ensureRun()

  return {
    get started() {
      return started
    },
    hud() {
      return host.slots.map((slot, i) => ({
        label: slot.name,
        primary: `${stars[i] ?? 0}★`,
        cue: status.textContent ?? '',
        detail: run ? run.hud()[i]?.primary : undefined,
        color: slot.color,
      }))
    },
    onFrame(poses, tMs, view) {
      if (!started || mode === 'podium' || mode === 'pick' || mode === 'saving') return
      if (mode === 'rest') {
        if (tMs >= restUntil) {
          mode = 'play'
          index += 1
          void ensureRun()
        }
        return
      }
      if (!run) {
        void ensureRun()
        return
      }
      run.onPoses(poses, tMs, view)
      if (run.phase === 'summary') void finishRound(tMs)
    },
    destroy() {
      run?.abort()
      overlay.remove()
    },
  }
}

export function partyRoundCountFromSearch(search = location.search): number {
  const raw = new URLSearchParams(search).get('partyRounds')
  const n = Number(raw)
  if (n === 3 || n === 5) return n
  return 5
}

export function partySeedFromSearch(search = location.search): number {
  const raw = new URLSearchParams(search).get('partySeed')
  const n = Number(raw)
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 1
}
