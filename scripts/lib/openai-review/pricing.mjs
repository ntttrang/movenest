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
 * @param {string} model
 * @param {{ input_tokens?: number, output_tokens?: number, total_tokens?: number }} usage
 */
export function estimateCostUsd(model, usage) {
  const key = Object.keys(MODEL_PRICE_PER_MTON).find((k) => model.startsWith(k)) || model
  const price = MODEL_PRICE_PER_MTON[key] || { input: 1.0, output: 5.0 }
  const input = Number(usage?.input_tokens || 0)
  const output = Number(usage?.output_tokens || 0)
  if (!input && !output && usage?.total_tokens) {
    // Fallback: treat all as input-ish if split missing
    return (Number(usage.total_tokens) / 1_000_000) * price.input
  }
  return (input / 1_000_000) * price.input + (output / 1_000_000) * price.output
}

export function formatUsd(n) {
  if (!Number.isFinite(n)) return 'n/a'
  if (n < 0.01) return `≈$${n.toFixed(4)}`
  return `≈$${n.toFixed(2)}`
}
