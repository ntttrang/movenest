import type { ActivityKey } from '@movenest/shared'
import { mulberry32 } from '../../engine/rng'

export interface PoolEntry {
  key: ActivityKey
  mechanic: string
}

/** Core pool until Phase 10 fills the marathon. */
export const PARTY_POOL_CORE: readonly PoolEntry[] = [
  { key: 'game:dumpling-catch', mechanic: 'catch' },
  { key: 'game:jelly-bonk', mechanic: 'bonk' },
  { key: 'game:statue-stop', mechanic: 'freeze' },
  { key: 'game:touch-targets', mechanic: 'reach' },
  { key: 'game:duck-jump', mechanic: 'dodge' },
]

export const PARTY_ROUND_MS = 30_000

export function marathonAvailable(poolSize: number): boolean {
  return poolSize >= 9
}

/**
 * Seeded shuffle. No repeats. No two rounds of the same mechanic in a row.
 * 9-round marathon is refused until the pool has 9 games.
 */
export function planPartyRounds(
  seed: number,
  rounds: number,
  pool: readonly PoolEntry[] = PARTY_POOL_CORE,
): ActivityKey[] {
  if (rounds === 9 && !marathonAvailable(pool.length)) {
    throw new Error('Marathon needs nine games')
  }
  if (rounds > pool.length) throw new Error('Not enough games for that many rounds')
  if (rounds < 1) throw new Error('Need at least one round')
  const rng = mulberry32(seed >>> 0)
  const order = [...pool]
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
