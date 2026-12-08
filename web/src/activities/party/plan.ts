import type { ActivityKey } from '@movenest/shared'
import { mulberry32 } from '../../engine/rng'

export interface PoolEntry {
  key: ActivityKey
  mechanic: string
}

/**
 * 3- and 5-round mixes. Touch Targets and Duck & Jump stay here.
 * The marathon uses PARTY_MARATHON so nine rounds can play nine games once.
 */
export const PARTY_POOL_CORE: readonly PoolEntry[] = [
  { key: 'game:dumpling-catch', mechanic: 'catch' },
  { key: 'game:jelly-bonk', mechanic: 'bonk' },
  { key: 'game:statue-stop', mechanic: 'freeze' },
  { key: 'game:touch-targets', mechanic: 'reach' },
  { key: 'game:duck-jump', mechanic: 'dodge' },
  { key: 'game:rain-maker', mechanic: 'rain' },
  { key: 'game:pancake-stack', mechanic: 'stack' },
  { key: 'game:dragon-paddle', mechanic: 'paddle' },
  { key: 'game:lantern-keeper', mechanic: 'lantern' },
  { key: 'game:chefs-order', mechanic: 'order' },
  { key: 'game:ufo-weave', mechanic: 'weave' },
]

/** Nine party games, each with its own mechanic, played once in a marathon. */
export const PARTY_MARATHON: readonly PoolEntry[] = [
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

export const PARTY_ROUND_MS = 30_000

export function marathonAvailable(poolSize: number): boolean {
  return poolSize >= 9
}

/**
 * Seeded shuffle. No repeats. No two rounds of the same mechanic in a row.
 * A 9-round call with no pool uses PARTY_MARATHON, so each of those games plays once.
 */
export function planPartyRounds(
  seed: number,
  rounds: number,
  pool?: readonly PoolEntry[],
): ActivityKey[] {
  const source = pool ?? (rounds === 9 ? PARTY_MARATHON : PARTY_POOL_CORE)
  if (rounds === 9 && !marathonAvailable(source.length)) {
    throw new Error('Marathon needs nine games')
  }
  if (rounds > source.length) throw new Error('Not enough games for that many rounds')
  if (rounds < 1) throw new Error('Need at least one round')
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
  return order.slice(0, rounds).map((entry) => entry.key)
}

export function sameMechanicAdjacent(keys: readonly ActivityKey[], pool: readonly PoolEntry[]): boolean {
  const mechanic = new Map(pool.map((p) => [p.key, p.mechanic]))
  for (let i = 1; i < keys.length; i++) {
    if (mechanic.get(keys[i]!) && mechanic.get(keys[i]!) === mechanic.get(keys[i - 1]!)) return true
  }
  return false
}
