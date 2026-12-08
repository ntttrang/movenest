import {
  isActivityVisible,
  showHiddenFromSearch,
  type ActivityKey,
} from '@movenest/shared'
import { mulberry32 } from '../../engine/rng'

export interface PoolEntry {
  key: ActivityKey
  mechanic: string
}

/**
 * Full party-capable arcade list. Filtered by catalog visibility at plan time
 * so flipping `hidden` (or `?showHidden=1`) brings games back into Nest Party.
 */
export const PARTY_POOL_ALL: readonly PoolEntry[] = [
  { key: 'game:dumpling-catch', mechanic: 'catch' },
  { key: 'game:jelly-bonk', mechanic: 'bonk' },
  { key: 'game:statue-stop', mechanic: 'freeze' },
  { key: 'game:dragon-paddle', mechanic: 'paddle' },
  { key: 'game:rooftop-rush', mechanic: 'rush' },
  { key: 'game:touch-targets', mechanic: 'reach' },
  { key: 'game:duck-jump', mechanic: 'dodge' },
  { key: 'game:rain-maker', mechanic: 'rain' },
  { key: 'game:pancake-stack', mechanic: 'stack' },
  { key: 'game:lantern-keeper', mechanic: 'lantern' },
  { key: 'game:chefs-order', mechanic: 'order' },
  { key: 'game:ufo-weave', mechanic: 'weave' },
]

/** Nine distinct-mechanic games used when a marathon is available. */
export const PARTY_MARATHON_ALL: readonly PoolEntry[] = [
  { key: 'game:dumpling-catch', mechanic: 'catch' },
  { key: 'game:jelly-bonk', mechanic: 'bonk' },
  { key: 'game:statue-stop', mechanic: 'freeze' },
  { key: 'game:rain-maker', mechanic: 'rain' },
  { key: 'game:pancake-stack', mechanic: 'stack' },
  { key: 'game:dragon-paddle', mechanic: 'paddle' },
  { key: 'game:lantern-keeper', mechanic: 'lantern' },
  { key: 'game:chefs-order', mechanic: 'order' },
  { key: 'game:ufo-weave', mechanic: 'weave' },
]

export function partyPool(showHidden = showHiddenFromSearch()): PoolEntry[] {
  return PARTY_POOL_ALL.filter((entry) => isActivityVisible(entry.key, showHidden))
}

export function partyMarathon(showHidden = showHiddenFromSearch()): PoolEntry[] {
  return PARTY_MARATHON_ALL.filter((entry) => isActivityVisible(entry.key, showHidden))
}

/** @deprecated Prefer partyPool() — kept for tests that pin the focused five. */
export const PARTY_POOL_CORE: readonly PoolEntry[] = PARTY_POOL_ALL.filter((entry) =>
  isActivityVisible(entry.key, false),
)

/** @deprecated Prefer partyMarathon() — aliases the current visible marathon set. */
export const PARTY_MARATHON: readonly PoolEntry[] = partyMarathon(false)

export const PARTY_ROUND_MS = 30_000

export function marathonAvailable(poolSize: number): boolean {
  return poolSize >= 9
}

/** Clamp UI / query round counts to what the current pool can support. */
export function clampPartyRounds(rounds: number, poolSize: number): number {
  if (rounds === 9 && marathonAvailable(poolSize)) return 9
  if (rounds === 3 && poolSize >= 3) return 3
  if (rounds === 5 && poolSize >= 5) return 5
  if (poolSize >= 5) return 5
  if (poolSize >= 3) return 3
  return Math.max(1, poolSize)
}

/**
 * Seeded shuffle. No repeats. No two rounds of the same mechanic in a row.
 * A 9-round call with no pool uses the visible marathon list when available;
 * otherwise it clamps to the focused 3/5 pool instead of throwing.
 */
export function planPartyRounds(
  seed: number,
  rounds: number,
  pool?: readonly PoolEntry[],
): ActivityKey[] {
  const showHidden = showHiddenFromSearch()
  let source: readonly PoolEntry[]
  let count: number
  if (pool) {
    source = pool
    count = rounds
  } else if (rounds === 9 && marathonAvailable(partyMarathon(showHidden).length)) {
    source = partyMarathon(showHidden)
    count = 9
  } else {
    source = partyPool(showHidden)
    count = clampPartyRounds(rounds === 9 ? 5 : rounds, source.length)
  }
  if (count === 9 && !marathonAvailable(source.length)) {
    throw new Error('Marathon needs nine games')
  }
  if (count > source.length) throw new Error('Not enough games for that many rounds')
  if (count < 1) throw new Error('Need at least one round')
  const rng = mulberry32(seed >>> 0)
  const order = [...source]
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    const a = order[i]!
    order[i] = order[j]!
    order[j] = a
  }
  for (let pass = 0; pass < order.length * 2; pass++) {
    let clash = false
    for (let i = 1; i < order.length; i++) {
      if (order[i]!.mechanic !== order[i - 1]!.mechanic) continue
      clash = true
      const swap =
        order.findIndex((entry, k) => k > i && entry.mechanic !== order[i - 1]!.mechanic) >= 0
          ? order.findIndex((entry, k) => k > i && entry.mechanic !== order[i - 1]!.mechanic)
          : i >= 2
            ? i - 2
            : -1
      if (swap >= 0) {
        const tmp = order[i]!
        order[i] = order[swap]!
        order[swap] = tmp
      }
    }
    if (!clash) break
  }
  return order.slice(0, count).map((entry) => entry.key)
}

export function sameMechanicAdjacent(keys: readonly ActivityKey[], pool: readonly PoolEntry[]): boolean {
  const mechanic = new Map(pool.map((p) => [p.key, p.mechanic]))
  for (let i = 1; i < keys.length; i++) {
    if (mechanic.get(keys[i]!) && mechanic.get(keys[i]!) === mechanic.get(keys[i - 1]!)) return true
  }
  return false
}
