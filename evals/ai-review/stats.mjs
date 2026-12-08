/**
 * Interval and paired-comparison helpers for the review eval.
 * Deterministic given a seed. No network.
 */

/** @param {number} seed */
export function mulberry32(seed) {
  let a = seed >>> 0
  return function rand() {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * Wilson score interval for a binomial proportion.
 * @param {number} successes
 * @param {number} n
 * @param {number} [z]
 * @returns {{ p: number|null, low: number|null, high: number|null, successes: number, n: number }}
 */
export function wilsonInterval(successes, n, z = 1.96) {
  const k = Number(successes) || 0
  const total = Number(n) || 0
  if (total <= 0) return { p: null, low: null, high: null, successes: k, n: 0 }
  const p = k / total
  const z2 = z * z
  const denom = 1 + z2 / total
  const centre = (p + z2 / (2 * total)) / denom
  const margin =
    (z * Math.sqrt((p * (1 - p) + z2 / (4 * total)) / total)) / denom
  return {
    p,
    low: Math.max(0, centre - margin),
    high: Math.min(1, centre + margin),
    successes: k,
    n: total,
  }
}

/**
 * McNemar's test (no continuity correction) on paired binary outcomes.
 * `b` is A-miss / B-hit, `c` is A-hit / B-miss.
 * @param {Array<{ a: boolean, b: boolean }>} pairs
 */
export function mcnemar(pairs) {
  let discordantB = 0
  let discordantC = 0
  let both = 0
  let neither = 0
  for (const pair of pairs || []) {
    const a = Boolean(pair.a)
    const b = Boolean(pair.b)
    if (a && b) both += 1
    else if (!a && !b) neither += 1
    else if (!a && b) discordantB += 1
    else discordantC += 1
  }
  const discordant = discordantB + discordantC
  const statistic = discordant === 0 ? 0 : (discordantB - discordantC) ** 2 / discordant
  return {
    n: (pairs || []).length,
    both,
    neither,
    b: discordantB,
    c: discordantC,
    statistic,
  }
}

/**
 * Cluster bootstrap of a scalar statistic. Resamples whole cases with replacement.
 * @param {Array<object>} clusters
 * @param {(sample: object[]) => number} stat
 * @param {{ iterations?: number, seed?: number }} [opts]
 */
export function clusterBootstrap(clusters, stat, opts = {}) {
  const list = clusters || []
  const iterations = opts.iterations ?? 1000
  const rand = mulberry32(opts.seed ?? 1)
  if (!list.length) return { low: null, high: null, samples: 0 }
  /** @type {number[]} */
  const samples = []
  for (let i = 0; i < iterations; i++) {
    const draw = []
    for (let j = 0; j < list.length; j++) {
      draw.push(list[Math.floor(rand() * list.length)])
    }
    const value = stat(draw)
    if (Number.isFinite(value)) samples.push(value)
  }
  if (!samples.length) return { low: null, high: null, samples: 0 }
  samples.sort((a, b) => a - b)
  const at = (q) => samples[Math.min(samples.length - 1, Math.max(0, Math.round(q * (samples.length - 1))))]
  return { low: at(0.025), high: at(0.975), samples: samples.length }
}

/**
 * pass@N (found in any repeat) and pass^N (found in every repeat), macro-averaged
 * over bugs. Each entry is the per-repeat hit list for one expected bug.
 * @param {boolean[][]} bugHits
 */
export function passRates(bugHits) {
  const bugs = bugHits || []
  if (!bugs.length) return { bugs: 0, repeats: 0, passAt: null, passEvery: null }
  const repeats = Math.max(...bugs.map((h) => h.length), 0)
  let any = 0
  let every = 0
  for (const hits of bugs) {
    const padded = Array.from({ length: repeats }, (_, i) => Boolean(hits[i]))
    if (padded.some(Boolean)) any += 1
    if (padded.length && padded.every(Boolean)) every += 1
  }
  return {
    bugs: bugs.length,
    repeats,
    passAt: any / bugs.length,
    passEvery: every / bugs.length,
  }
}

export function percentile(values, p) {
  const sorted = (values || []).filter((n) => Number.isFinite(n)).sort((a, b) => a - b)
  if (!sorted.length) return null
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))
  return sorted[idx]
}
