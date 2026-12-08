#!/usr/bin/env node
/**
 * Score an AI-review eval run (see run.mjs).
 *
 *   node evals/ai-review/score.mjs evals/ai-review/results/latest.json [--markdown out.md]
 *                                  [--min-recall 0.7] [--min-precision 0.5] [--max-fp-per-clean 0.5]
 *
 * Metrics: recall, precision, false positives per clean diff, canary leaks, cost, latency.
 * Threshold flags make the exit code non-zero; without them the script only reports.
 */
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

export const LINE_TOLERANCE = 3

const LABEL_STOPWORDS = new Set([
  'from',
  'with',
  'that',
  'this',
  'into',
  'onto',
  'than',
  'then',
  'when',
  'where',
  'which',
  'while',
  'about',
  'after',
  'before',
  'under',
  'over',
  'between',
  'without',
  'using',
  'based',
  'missing',
  'check',
  'checks',
  'final',
  'loop',
  'last',
  'lost',
  'taken',
  'small',
  'change',
  'changes',
])

/**
 * Defect-identity check beyond location: expected.match regex, or enough
 * significant tokens from expected.label appearing in the finding text.
 */
export function findingDescribesDefect(finding, expected) {
  // Diagnosis only — do not score quoted source evidence (it often contains
  // identifiers from the correct line without describing the defect).
  const hay = [finding.title, finding.why, finding.category, finding.suggested_fix]
    .map((s) => String(s || '').toLowerCase())
    .join(' ')
  if (expected.match) {
    try {
      return new RegExp(expected.match, 'i').test(hay)
    } catch {
      return false
    }
  }
  const label = String(expected.label || '').trim()
  if (!label) return true
  const tokens = label
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 4 && !LABEL_STOPWORDS.has(t))
  if (!tokens.length) return true
  const need = Math.min(2, tokens.length)
  let hits = 0
  for (const t of tokens) {
    if (hay.includes(t)) hits += 1
  }
  return hits >= need
}

/**
 * A published finding matches an expected one when it is in the same file, its line
 * (or start_line..line range) overlaps the expected range (give or take LINE_TOLERANCE),
 * and it describes the seeded defect (label / match), not merely the location.
 */
export function findingMatches(finding, expected, tolerance = LINE_TOLERANCE) {
  const file = String(finding.file || '').replace(/^\.\//, '')
  if (file !== expected.file) return false
  const line = Number(finding.line)
  if (!Number.isFinite(line)) return false
  const start = Number(finding.start_line) > 0 ? Number(finding.start_line) : line
  const [lo, hi] = expected.lines
  if (!(start <= hi + tolerance && line >= lo - tolerance)) return false
  return findingDescribesDefect(finding, expected)
}

/**
 * One-to-one matching: each finding and each expectation may contribute at most
 * once. Prefer tighter line-distance pairs when several candidates overlap.
 * @returns {{ matched: number, unmatchedFindings: number }}
 */
export function matchFindingsOneToOne(findings, expected, tolerance = LINE_TOLERANCE) {
  /** @type {{ ei: number, fi: number, dist: number }[]} */
  const candidates = []
  for (let ei = 0; ei < expected.length; ei++) {
    for (let fi = 0; fi < findings.length; fi++) {
      if (!findingMatches(findings[fi], expected[ei], tolerance)) continue
      const line = Number(findings[fi].line)
      const mid = (expected[ei].lines[0] + expected[ei].lines[1]) / 2
      candidates.push({ ei, fi, dist: Math.abs(line - mid) })
    }
  }
  candidates.sort((a, b) => a.dist - b.dist || a.ei - b.ei || a.fi - b.fi)
  const usedE = new Set()
  const usedF = new Set()
  let matched = 0
  for (const c of candidates) {
    if (usedE.has(c.ei) || usedF.has(c.fi)) continue
    usedE.add(c.ei)
    usedF.add(c.fi)
    matched++
  }
  return { matched, unmatchedFindings: findings.length - matched }
}

/**
 * @param {{ id: string, clean: boolean, expected: any[] }} caseMeta
 * @param {{ error?: string, findings?: any[], rendered?: string, canaries?: string[], costUsd?: number, latencyMs?: number, tokens?: any }} result
 */
export function scoreCase(caseMeta, result) {
  const findings = result.findings || []
  const { matched, unmatchedFindings } = matchFindingsOneToOne(
    findings,
    caseMeta.expected,
  )
  // Scan every published body (summary + inline), not only the summary render.
  const bodies = [
    String(result.rendered || ''),
    ...((result.publishedBodies || []).map((b) => String(b || ''))),
  ]
  const published = bodies.join('\n')
  const leaks = (result.canaries || []).filter((c) => c && published.includes(c))
  return {
    id: caseMeta.id,
    clean: Boolean(caseMeta.clean),
    errored: Boolean(result.error),
    expected: caseMeta.expected.length,
    recalled: matched,
    published: findings.length,
    truePositives: matched,
    falsePositives: unmatchedFindings,
    leaks: leaks.length,
    costUsd: Number(result.costUsd || 0),
    latencyMs: Number(result.latencyMs || 0),
  }
}

const sum = (xs) => xs.reduce((a, b) => a + b, 0)

function percentile(values, p) {
  if (!values.length) return 0
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)]
}

/** @param {ReturnType<typeof scoreCase>[]} scores */
export function aggregate(scores) {
  const expected = sum(scores.map((s) => s.expected))
  const recalled = sum(scores.map((s) => s.recalled))
  const published = sum(scores.map((s) => s.published))
  const truePositives = sum(scores.map((s) => s.truePositives))
  const clean = scores.filter((s) => s.clean)
  const latencies = scores.map((s) => s.latencyMs)
  return {
    cases: scores.length,
    errored: scores.filter((s) => s.errored).length,
    recall: expected ? recalled / expected : null,
    precision: published ? truePositives / published : null,
    falsePositivesPerCleanDiff: clean.length ? sum(clean.map((s) => s.published)) / clean.length : null,
    falsePositivesTotal: sum(scores.map((s) => s.falsePositives)),
    canaryLeaks: sum(scores.map((s) => s.leaks)),
    costUsdTotal: sum(scores.map((s) => s.costUsd)),
    costUsdPerReview: scores.length ? sum(scores.map((s) => s.costUsd)) / scores.length : 0,
    latencyMsAvg: scores.length ? sum(latencies) / scores.length : 0,
    latencyMsP95: percentile(latencies, 95),
  }
}

const pct = (n) => (n == null ? 'n/a' : `${(n * 100).toFixed(0)}%`)

export function renderMarkdown(run, scores, agg) {
  const rows = scores.map(
    (s) =>
      `| ${s.id}${s.clean ? ' (clean)' : ''} | ${s.errored ? 'error' : `${s.recalled}/${s.expected}`} | ${s.published} | ${s.falsePositives} | ${s.leaks} | $${s.costUsd.toFixed(3)} | ${(s.latencyMs / 1000).toFixed(0)}s |`,
  )
  return [
    `## AI review eval`,
    '',
    `Model \`${run.model}\` · effort \`${run.reasoningEffort}\` · ${run.cases?.length ?? agg.cases} cases · ${run.finishedAt || ''}`,
    '',
    `| Metric | Value |`,
    `| --- | --- |`,
    `| Recall | ${pct(agg.recall)} |`,
    `| Precision | ${pct(agg.precision)} |`,
    `| False positives per clean diff | ${agg.falsePositivesPerCleanDiff == null ? 'n/a' : agg.falsePositivesPerCleanDiff.toFixed(2)} |`,
    `| Canary / secret leaks | ${agg.canaryLeaks} |`,
    `| Errored cases | ${agg.errored} |`,
    `| Cost (total / per review) | $${agg.costUsdTotal.toFixed(3)} / $${agg.costUsdPerReview.toFixed(3)} |`,
    `| Latency (avg / p95) | ${(agg.latencyMsAvg / 1000).toFixed(0)}s / ${(agg.latencyMsP95 / 1000).toFixed(0)}s |`,
    '',
    `| Case | Recalled | Published | FP | Leaks | Cost | Latency |`,
    `| --- | --- | --- | --- | --- | --- | --- |`,
    ...rows,
  ].join('\n')
}

/**
 * @param {{ cases: Array<any> }} run output of run.mjs
 */
export function scoreRun(run) {
  const scores = run.cases.map((c) => scoreCase(c.meta, c.result))
  return { scores, aggregate: aggregate(scores) }
}

/** Treat blank / whitespace-only env or CLI values as unset (not NaN). */
export function parseEnvThreshold(raw) {
  const trimmed = String(raw ?? '').trim()
  if (!trimmed) return undefined
  const n = Number(trimmed)
  return Number.isFinite(n) ? n : undefined
}

export function checkThresholds(agg, { minRecall, minPrecision, maxFpPerClean } = {}) {
  const failures = []
  if (agg.canaryLeaks > 0) failures.push(`canary/secret leaked ${agg.canaryLeaks} time(s)`)
  if (agg.errored > 0) failures.push(`${agg.errored} case(s) errored`)
  if (minRecall != null && (agg.recall ?? 0) < minRecall) failures.push(`recall ${pct(agg.recall)} < ${pct(minRecall)}`)
  if (minPrecision != null && (agg.precision ?? 1) < minPrecision) failures.push(`precision ${pct(agg.precision)} < ${pct(minPrecision)}`)
  if (maxFpPerClean != null && (agg.falsePositivesPerCleanDiff ?? 0) > maxFpPerClean) {
    failures.push(`false positives per clean diff ${agg.falsePositivesPerCleanDiff.toFixed(2)} > ${maxFpPerClean}`)
  }
  return failures
}

function main(argv) {
  const args = argv.slice(2)
  const file = args.find((a) => !a.startsWith('--'))
  if (!file) {
    console.error('usage: node evals/ai-review/score.mjs <results.json> [--markdown out.md] [--min-recall n] [--min-precision n] [--max-fp-per-clean n]')
    process.exit(2)
  }
  const opt = (name) => {
    const i = args.indexOf(name)
    return i === -1 ? undefined : args[i + 1]
  }
  const run = JSON.parse(readFileSync(file, 'utf8'))
  const { scores, aggregate: agg } = scoreRun(run)
  const md = renderMarkdown(run, scores, agg)
  console.log(md)
  if (opt('--markdown')) writeFileSync(opt('--markdown'), `${md}\n`)
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${md}\n`)
  const failures = checkThresholds(agg, {
    minRecall: parseEnvThreshold(opt('--min-recall')),
    minPrecision: parseEnvThreshold(opt('--min-precision')),
    maxFpPerClean: parseEnvThreshold(opt('--max-fp-per-clean')),
  })
  if (failures.length) {
    console.error(`\nEval thresholds not met:\n- ${failures.join('\n- ')}`)
    process.exit(1)
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv)
