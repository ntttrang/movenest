/** Rough USD per 1M tokens (short context) for cost footer estimates. */
export const MODEL_PRICE_PER_MTON = Object.freeze({
  'gpt-6.1-terra': { input: 1.0, output: 5.0 },
  'gpt-6-luna': { input: 0.1, output: 0.5 },
  'gpt-6.2-sol': { input: 2.0, output: 10.0 },
  'gpt-6.2-astra': { input: 8.0, output: 40.0 },
  'gpt-5.4-mini': { input: 0.75, output: 4.5 },
  'gpt-5-mini': { input: 0.25, output: 2.0 },
})

/**
 * Cached input is billed at a fraction of the normal input price. Conservative
 * estimate (the stateless replay re-sends the transcript each step, so most of it hits the cache).
 */
export const CACHED_INPUT_FACTOR = 0.1
const CACHE_READ_FACTOR = Object.freeze({
  'gpt-6.2-sol': 0.05,
  'gpt-6.2-astra': 0.05,
  'gpt-6.1-terra': 0.05,
})
export const CACHE_WRITE_FACTOR = 1.25

export function cacheReadFactor(model) {
  const name = String(model || '')
  const key = Object.keys(CACHE_READ_FACTOR).find((item) => name.startsWith(item))
  return key ? CACHE_READ_FACTOR[key] : CACHED_INPUT_FACTOR
}

/**
 * @param {string} model
 * @param {{ input_tokens?: number, output_tokens?: number, total_tokens?: number, cached_tokens?: number }} usage
 */
export function estimateCostUsd(model, usage) {
  const key = Object.keys(MODEL_PRICE_PER_MTON).find((k) => model.startsWith(k)) || model
  const price = MODEL_PRICE_PER_MTON[key] || { input: 1.0, output: 5.0 }
  const input = Number(usage?.input_tokens || 0)
  const output = Number(usage?.output_tokens || 0)
  const cached = Math.min(input, Math.max(0, Number(usage?.cached_tokens || 0)))
  const writeRaw = Number(usage?.cache_write_tokens || usage?.input_tokens_details?.cache_write_tokens || 0)
  const writes = Math.min(Math.max(0, input - cached), Math.max(0, writeRaw))
  if (!input && !output && usage?.total_tokens) {
    // Fallback: treat all as input-ish if split missing
    return (Number(usage.total_tokens) / 1_000_000) * price.input
  }
  const uncached = input - cached - writes
  return (
    (uncached / 1_000_000) * price.input +
    (writes / 1_000_000) * price.input * CACHE_WRITE_FACTOR +
    (cached / 1_000_000) * price.input * cacheReadFactor(model) +
    (output / 1_000_000) * price.output
  )
}

export function formatUsd(n) {
  if (!Number.isFinite(n)) return 'n/a'
  if (n < 0.01) return `≈$${n.toFixed(4)}`
  return `≈$${n.toFixed(2)}`
}
