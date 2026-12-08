/**
 * One verifier call per draft candidate. Overflow past the cap is not verified
 * and is not published inline.
 */
import { runSelfCheck } from './self-check.mjs'

export const DEFAULT_MAX_CANDIDATES = 6
export const MAX_CANDIDATE_CAP = 12

/** Positive integer in range, or the fallback when the value is blank or invalid. */
export function boundedCount(raw, fallback, min = 1, max = MAX_CANDIDATE_CAP) {
  if (raw == null || String(raw).trim() === '') return fallback
  const n = Number(raw)
  if (!Number.isInteger(n) || n < min || n > max) return fallback
  return n
}

const CANDIDATE_RE =
  /^###\s+\d+\.\s+\[(critical|high|medium|low)\]\s+`?([A-Za-z0-9_./-]+\.[A-Za-z0-9]+):(\d+)`?\s+[—–-]\s+(.+)$/gm

const SEVERITY_RANK = { low: 1, medium: 2, high: 3, critical: 4 }

/** @param {string} draftText */
export function extractCandidates(draftText) {
  const text = String(draftText || '')
  /** @type {Array<{ severity: string, file: string, line: number, title: string, draft: string }>} */
  const out = []
  const seen = new Set()
  for (const match of text.matchAll(CANDIDATE_RE)) {
    const file = match[2].replace(/^\.\//, '')
    const line = Number(match[3])
    const title = match[4].trim().slice(0, 200)
    const key = `${file}:${line}:${title}`
    if (seen.has(key) || !Number.isFinite(line)) continue
    seen.add(key)
    out.push({
      severity: match[1],
      file,
      line,
      title,
      draft: match[0],
    })
  }
  return out
}

function emptyUsage() {
  return {
    input_tokens: 0,
    output_tokens: 0,
    cached_tokens: 0,
    cache_write_tokens: 0,
    total_tokens: 0,
    uncached_budget_tokens: 0,
  }
}

function addUsage(into, usage) {
  into.input_tokens += Number(usage?.input_tokens || 0)
  into.output_tokens += Number(usage?.output_tokens || 0)
  into.cached_tokens += Number(usage?.cached_tokens || 0)
  into.cache_write_tokens += Number(usage?.cache_write_tokens || 0)
  into.total_tokens += Number(usage?.total_tokens || 0)
  into.uncached_budget_tokens += Number(usage?.uncached_budget_tokens || 0)
}

/**
 * @param {object} opts same shape as runSelfCheck, plus candidates and maxCandidates
 */
export async function verifyCandidates(opts) {
  const { candidates = [], maxCandidates = DEFAULT_MAX_CANDIDATES, ...rest } = opts
  const cap =
    Number.isInteger(maxCandidates) && maxCandidates >= 1 ? maxCandidates : DEFAULT_MAX_CANDIDATES
  const ranked = [...candidates].sort(
    (a, b) =>
      (b.votes || 0) - (a.votes || 0) || (SEVERITY_RANK[b.severity] || 0) - (SEVERITY_RANK[a.severity] || 0),
  )
  const selected = ranked.slice(0, cap)
  const overflow = ranked.slice(cap)
  const usage = emptyUsage()
  const findings = []
  const droppedFindings = []
  const confirmedUngrounded = []
  const worthALook = overflow.map((candidate) => ({
    file: candidate.file,
    line: candidate.line,
    title: candidate.title,
    severity: candidate.severity,
    worthReason: 'over the per-review candidate cap; not verified',
  }))
  const hypotheses = []
  const verifyEvidence = []
  let verifySteps = 0
  let verifyToolCalls = 0
  let summary = ''
  let planConformance = 'n/a'
  let stoppedNote = ''
  let sequenceNote = 'n/a'
  /** @type {any[]} */
  let walkthrough = []

  for (const candidate of selected) {
    const effort = candidate.severity === 'critical' ? 'xhigh' : 'high'
    const steps = Math.min(6, Math.max(3, Number(rest.maxVerifySteps) || 4))
    let one
    try {
      one = await runSelfCheck({
        ...rest,
        reasoningEffort: effort,
        maxVerifySteps: steps,
        draftText: [
          `Verify this single candidate. Do not add unrelated findings.`,
          candidate.draft,
          `File ${candidate.file} line ${candidate.line}. Claim: ${candidate.title}`,
        ].join('\n'),
        inlineMinSeverity: rest.inlineMinSeverity || 'medium',
        mapSeverity: true,
      })
    } catch (err) {
      worthALook.push({
        file: candidate.file,
        line: candidate.line,
        title: candidate.title,
        severity: candidate.severity,
        worthReason: `verifier error: ${String(err?.message || err).slice(0, 160)}`,
      })
      continue
    }
    addUsage(usage, one.usage)
    verifySteps += one.verifySteps || 0
    verifyToolCalls += one.verifyToolCalls || 0
    findings.push(...(one.findings || []))
    droppedFindings.push(...(one.droppedFindings || []))
    confirmedUngrounded.push(...(one.confirmedUngrounded || []))
    worthALook.push(...(one.worthALook || []))
    hypotheses.push(...(one.hypotheses || []))
    verifyEvidence.push(...(one.verifyEvidence || []))
    if (!summary && one.summary) summary = one.summary
    if (one.planConformance && one.planConformance !== 'n/a') planConformance = one.planConformance
    if (one.stoppedNote) stoppedNote = one.stoppedNote
    if (one.sequenceNote && one.sequenceNote !== 'n/a') sequenceNote = one.sequenceNote
    if (!walkthrough.length && one.walkthrough?.length) walkthrough = one.walkthrough
  }

  return {
    summary: summary || (findings.length ? 'Verified candidates.' : 'No candidate was confirmed.'),
    planConformance,
    stoppedNote,
    sequenceNote,
    walkthrough,
    hypotheses,
    findings,
    relatedFindings: [],
    droppedFindings,
    confirmedUngrounded,
    worthALook,
    dropped: droppedFindings.length,
    usage,
    verifySteps,
    verifyToolCalls,
    verifyEvidence,
  }
}
