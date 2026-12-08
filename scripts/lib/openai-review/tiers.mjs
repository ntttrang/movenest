/**
 * Deterministic review tiers. A model triage answer can raise the tier.
 * It cannot lower a deep tier.
 */

const RISK_PATH =
  /^(backend\/src\/(api|routes)\/|backend\/lib\/|\.github\/workflows\/|web\/src\/(engine|motion|logic|ui|onboarding)\/|web\/src\/main\.ts$)/

const DOC_OR_TEST =
  /(\.(md|txt)$)|(^(docs|test|tests)\b)|(^|\/)(__tests__|__fixtures__|fixtures)\//i

const TEST_FILE = /\.test\.[cm]?[jt]sx?$/

const RANK = { light: 1, standard: 2, deep: 3 }
const NAMES = ['light', 'standard', 'deep']
const SEVERITY_RANK = { low: 1, medium: 2, high: 3, critical: 4 }

export function changedLineCount(patches) {
  let count = 0
  const values = patches instanceof Map ? patches.values() : Object.values(patches || {})
  for (const patch of values) {
    for (const line of String(patch || '').split('\n')) {
      if ((line.startsWith('+') && !line.startsWith('+++')) || (line.startsWith('-') && !line.startsWith('---'))) {
        count += 1
      }
    }
  }
  return count
}

function isDocOrTest(file) {
  return DOC_OR_TEST.test(file) || TEST_FILE.test(file)
}

/**
 * @param {{ changedFiles?: string[], lineCount?: number, tierHint?: string }} opts
 * @returns {'light'|'standard'|'deep'}
 */
export function classifyRiskTier(opts = {}) {
  const files = (opts.changedFiles || []).map((file) => String(file).replace(/^\.\//, ''))
  const hint = String(opts.tierHint || '').toLowerCase()
  const risky = files.some((file) => RISK_PATH.test(file))
  if (hint === 'deep' || risky || Number(opts.lineCount || 0) >= 400) return 'deep'
  const small = Number(opts.lineCount || 0) > 0 && Number(opts.lineCount || 0) < 40
  const docsOnly = files.length > 0 && files.every(isDocOrTest)
  if (docsOnly || small) return 'light'
  return 'standard'
}

/** Model output can only raise the deterministic tier. */
export function clampTier(deterministic, modelTier) {
  const base = RANK[deterministic] || RANK.standard
  const proposed = RANK[String(modelTier || '').toLowerCase()] || 0
  return NAMES[Math.max(base, proposed) - 1]
}

export function tierProfile(tier, env = {}) {
  if (tier === 'light') {
    return {
      tier: 'light',
      finders: 1,
      effort: 'medium',
      maxSteps: 6,
      maxTokens: 120_000,
      lenses: ['general'],
    }
  }
  if (tier === 'deep') {
    const requested = Number(env.OPENAI_REVIEW_DEEP_FINDERS || 2) || 2
    const finders = Math.min(3, Math.max(2, requested))
    const lenses = [
      'security, IAM, and workflow triggers',
      'engine math, mirroring, and off-by-one',
      'async lifecycle and UI state',
    ].slice(0, finders)
    return { tier: 'deep', finders, effort: 'high', maxSteps: 16, maxTokens: 400_000, lenses }
  }
  return {
    tier: 'standard',
    finders: 1,
    effort: 'high',
    maxSteps: 16,
    maxTokens: 400_000,
    lenses: ['general'],
  }
}

export function dedupeCandidates(candidates) {
  /** @type {any[]} */
  const kept = []
  for (const candidate of candidates) {
    const hit = kept.find(
      (item) => item.file === candidate.file && Math.abs(Number(item.line) - Number(candidate.line)) <= 5,
    )
    if (hit) {
      hit.votes = (hit.votes || 1) + 1
      if ((SEVERITY_RANK[candidate.severity] || 0) > (SEVERITY_RANK[hit.severity] || 0)) {
        hit.severity = candidate.severity
        hit.title = candidate.title
        hit.draft = candidate.draft
      }
      continue
    }
    kept.push({ ...candidate, votes: candidate.votes || 1 })
  }
  kept.sort(
    (a, b) =>
      (b.votes || 1) - (a.votes || 1) ||
      (SEVERITY_RANK[b.severity] || 0) - (SEVERITY_RANK[a.severity] || 0),
  )
  return kept
}

function parseTier(text) {
  const match = String(text || '').toLowerCase().match(/\b(light|standard|deep)\b/)
  return match ? match[1] : ''
}

/** One cheap call. Failures keep the deterministic tier. */
export async function resolveTier(opts) {
  const deterministic = classifyRiskTier(opts)
  if (!opts.modelTriage || !opts.client) return deterministic
  try {
    const response = await opts.client.createResponse({
      model: opts.triageModel || 'gpt-6-luna',
      instructions: 'Reply with one word: light, standard, or deep. Do not downgrade a security-sensitive diff.',
      input: `Files:\n${(opts.changedFiles || []).slice(0, 40).join('\n')}\nLines: ${opts.lineCount || 0}`,
      reasoning: { effort: 'low' },
      store: false,
      max_output_tokens: 32,
    })
    const text = (response.output || [])
      .flatMap((item) => item.content || [])
      .map((part) => part.text || '')
      .join('\n')
    return clampTier(deterministic, parseTier(text))
  } catch {
    return deterministic
  }
}
