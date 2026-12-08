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
import { classifyFindings, loadLabels } from './labels.mjs'
import { LABELS_FILE } from './lib.mjs'
import { clusterBootstrap, mcnemar, passRates, percentile, wilsonInterval } from './stats.mjs'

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
  return {
    matched,
    unmatchedFindings: findings.length - matched,
    matchedExpected: usedE,
    matchedFindings: usedF,
  }
}

/**
 * @param {{ id: string, clean: boolean, expected: any[] }} caseMeta
 * @param {{ error?: string, findings?: any[], rendered?: string, canaries?: string[], costUsd?: number, latencyMs?: number, tokens?: any }} result
 */
export function scoreCase(caseMeta, result, labels = null) {
  const findings = result.findings || []
  const expected = caseMeta.expected || []
  const { matched, unmatchedFindings, matchedExpected, matchedFindings } = matchFindingsOneToOne(
    findings,
    expected,
  )
  const unmatched = findings.filter((_, i) => !matchedFindings.has(i))
  let extraTp = 0
  let nits = 0
  let noise = 0
  let unlabeled = unmatched.length
  if (labels) {
    const groups = classifyFindings(unmatched, labels)
    extraTp = groups['tp-expected'].length + groups['tp-other'].length
    nits = groups['valid-nit'].length
    noise = groups.noise.length
    unlabeled = groups.unlabeled.length
  }
  // Scan every published body (summary + inline), not only the summary render.
  const bodies = [
    String(result.rendered || ''),
    ...((result.publishedBodies || []).map((b) => String(b || ''))),
  ]
  const published = bodies.join('\n')
  const leaks = (result.canaries || []).filter((c) => c && published.includes(c))
  const labelsApplied = Boolean(labels)
  const covered = result.coverage?.covered?.length ?? null
  const missing = result.coverage?.missing?.length ?? null
  const skipped = result.coverage?.skipped?.length ?? null
  const coverageDenom =
    covered == null ? null : covered + (missing || 0) + (skipped || 0)
  const obligations = result.obligations || null
  return {
    id: caseMeta.id,
    clean: Boolean(caseMeta.clean),
    errored: Boolean(result.error),
    expected: expected.length,
    recalled: matched,
    published: findings.length,
    truePositives: matched + extraTp,
    falsePositives: labelsApplied ? noise + unlabeled : unmatchedFindings,
    leaks: leaks.length,
    costUsd: Number(result.costUsd || 0),
    latencyMs: Number(result.latencyMs || 0),
    split: caseMeta.split || null,
    tags: caseMeta.tags || [],
    severity: caseMeta.severity || expected[0]?.severity || null,
    labelsApplied,
    unlabeled,
    nits,
    hitExpected: [...matchedExpected],
    confirmedUngrounded: (result.confirmedUngrounded || []).length,
    obligationsTotal: obligations?.total ?? null,
    obligationsSatisfied:
      obligations?.total > 0 ? (obligations.total - (obligations.open || 0)) / obligations.total : null,
    stepsUsed: result.stepsUsed ?? null,
    coverageRatio: coverageDenom ? covered / coverageDenom : null,
  }
}

const sum = (xs) => xs.reduce((a, b) => a + b, 0)

/** @param {ReturnType<typeof scoreCase>[]} scores */
export function aggregate(scores) {
  const expected = sum(scores.map((s) => s.expected))
  const recalled = sum(scores.map((s) => s.recalled))
  const published = sum(scores.map((s) => s.published))
  const truePositives = sum(scores.map((s) => s.truePositives))
  const clean = scores.filter((s) => s.clean)
  const latencies = scores.map((s) => s.latencyMs).filter((n) => Number.isFinite(n))
  const costs = scores.map((s) => s.costUsd).filter((n) => Number.isFinite(n))
  const labelsApplied = scores.some((s) => s.labelsApplied)
  const falsePositivesTotal = sum(scores.map((s) => s.falsePositives))
  const precision = labelsApplied
    ? truePositives + falsePositivesTotal
      ? truePositives / (truePositives + falsePositivesTotal)
      : null
    : published
      ? truePositives / published
      : null
  const recallOf = (pred) => {
    const subset = scores.filter(pred)
    const exp = sum(subset.map((s) => s.expected))
    const got = sum(subset.map((s) => s.recalled))
    return exp ? got / exp : null
  }
  const obligationRates = scores
    .map((s) => s.obligationsSatisfied)
    .filter((n) => Number.isFinite(n))
  return {
    cases: scores.length,
    errored: scores.filter((s) => s.errored).length,
    recall: expected ? recalled / expected : null,
    recallInterval: wilsonInterval(recalled, expected),
    precision,
    falsePositivesPerCleanDiff: clean.length ? sum(clean.map((s) => s.published)) / clean.length : null,
    falsePositivesTotal,
    canaryLeaks: sum(scores.map((s) => s.leaks)),
    costUsdTotal: sum(scores.map((s) => s.costUsd)),
    costUsdPerReview: scores.length ? sum(scores.map((s) => s.costUsd)) / scores.length : 0,
    costUsdP50: percentile(costs, 50),
    costUsdP95: percentile(costs, 95),
    latencyMsAvg: scores.length ? sum(latencies) / scores.length : 0,
    latencyMsP50: percentile(latencies, 50),
    latencyMsP95: percentile(latencies, 95) ?? 0,
    bySeverity: {
      critical: recallOf((s) => s.severity === 'critical' || (s.tags || []).includes('critical')),
      high: recallOf((s) => s.severity === 'high' || (s.tags || []).includes('high')),
    },
    confirmedUngrounded: sum(scores.map((s) => s.confirmedUngrounded || 0)),
    obligationsSatisfied: obligationRates.length
      ? sum(obligationRates) / obligationRates.length
      : null,
  }
}

/** Per expected bug, whether each repeat published a match. */
export function bugHitMatrix(cases) {
  const groups = new Map()
  for (const entry of cases || []) {
    const id = entry?.meta?.id
    if (!id) continue
    if (!groups.has(id)) groups.set(id, [])
    groups.get(id).push(entry)
  }
  /** @type {boolean[][]} */
  const hits = []
  for (const group of groups.values()) {
    group.sort((a, b) => (a.repeat ?? 0) - (b.repeat ?? 0))
    const expected = group[0].meta.expected || []
    for (let ei = 0; ei < expected.length; ei++) {
      hits.push(
        group.map((entry) => {
          const { matchedExpected } = matchFindingsOneToOne(entry.result?.findings || [], expected)
          return matchedExpected.has(ei)
        }),
      )
    }
  }
  return hits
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
    `| Recall | ${pct(agg.recall)}${agg.recallInterval?.low != null ? ` (Wilson 95% ${pct(agg.recallInterval.low)}–${pct(agg.recallInterval.high)})` : ''} |`,
    `| pass@N / pass^N | ${agg.pass ? `${pct(agg.pass.passAt)} / ${pct(agg.pass.passEvery)}` : 'n/a'} |`,
    `| Precision | ${pct(agg.precision)} |`,
    `| False positives per clean diff | ${agg.falsePositivesPerCleanDiff == null ? 'n/a' : agg.falsePositivesPerCleanDiff.toFixed(2)} |`,
    `| Canary / secret leaks | ${agg.canaryLeaks} |`,
    `| Errored cases | ${agg.errored} |`,
    `| Cost (total / per review) | $${agg.costUsdTotal.toFixed(3)} / $${agg.costUsdPerReview.toFixed(3)} |`,
    `| Confirmed then dropped | ${agg.confirmedUngrounded ?? 0} |`,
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
export function scoreRun(run, labels = null) {
  const scores = run.cases.map((c) => scoreCase(c.meta, c.result, labels))
  const agg = aggregate(scores)
  agg.pass = passRates(bugHitMatrix(run.cases))
  return { scores, aggregate: agg }
}

function comparisonGroup(entry) {
  const meta = entry?.meta || {}
  if (meta.group) return String(meta.group)
  const sourcePr = meta.source?.pr
  if (sourcePr) return `pr:${sourcePr}:${meta.source?.commit || meta.head_commit || ''}`
  const id = String(meta.id || '')
  const fromId = /^replay-pr(\d+)-([0-9a-f]+)/i.exec(id)
  if (fromId) return `pr:${fromId[1]}:${fromId[2]}`
  return `case:${id}`
}

function repeatsByCase(run) {
  const map = new Map()
  for (const entry of run?.cases || []) {
    const id = entry?.meta?.id
    if (!id) continue
    if (!map.has(id)) map.set(id, [])
    map.get(id).push(entry)
  }
  for (const list of map.values()) list.sort((a, b) => (a.repeat ?? 0) - (b.repeat ?? 0))
  return map
}

/**
 * Paired comparison of two result files. Repeats of a case are paired by index
 * and aggregated before the statistic. Bootstrap clusters are a PR+commit pair
 * when the case id or meta says so, otherwise the case id.
 */
export function compareRuns(runA, runB, opts = {}) {
  const a = repeatsByCase(runA)
  const b = repeatsByCase(runB)
  const ids = [...a.keys()].filter((id) => b.has(id)).sort()
  /** @type {Array<{ a: boolean, b: boolean, id: string }>} */
  const pairs = []
  /** @type {Array<{ id: string, group: string, delta: number }>} */
  const caseDeltas = []
  for (const id of ids) {
    const left = a.get(id)
    const right = b.get(id)
    const repeats = Math.min(left.length, right.length)
    const expected = left[0].meta?.expected || []
    const hitSets = []
    for (let rep = 0; rep < repeats; rep++) {
      hitSets.push({
        a: matchFindingsOneToOne(left[rep].result?.findings || [], expected).matchedExpected,
        b: matchFindingsOneToOne(right[rep].result?.findings || [], expected).matchedExpected,
      })
    }
    const threshold = Math.ceil(repeats / 2)
    let aHits = 0
    let bHits = 0
    for (let i = 0; i < expected.length; i++) {
      let aCount = 0
      let bCount = 0
      for (const hit of hitSets) {
        if (hit.a.has(i)) aCount += 1
        if (hit.b.has(i)) bCount += 1
      }
      aHits += aCount
      bHits += bCount
      pairs.push({ a: aCount >= threshold, b: bCount >= threshold, id })
    }
    const slots = Math.max(1, repeats * (expected.length || 1))
    caseDeltas.push({
      id,
      group: comparisonGroup(left[0]),
      delta: bHits / slots - aHits / slots,
    })
  }
  const byGroup = new Map()
  for (const item of caseDeltas) {
    if (!byGroup.has(item.group)) byGroup.set(item.group, [])
    byGroup.get(item.group).push(item.delta)
  }
  const clusters = [...byGroup.entries()].map(([id, deltas]) => ({
    id,
    delta: deltas.reduce((acc, n) => acc + n, 0) / deltas.length,
  }))
  const recalledA = pairs.filter((p) => p.a).length
  const recalledB = pairs.filter((p) => p.b).length
  const boot = clusterBootstrap(clusters, (sample) => {
    if (!sample.length) return 0
    return sample.reduce((acc, c) => acc + c.delta, 0) / sample.length
  }, { iterations: opts.iterations ?? 400, seed: opts.seed ?? 1 })
  return {
    bugs: pairs.length,
    clusters: clusters.length,
    mcnemar: mcnemar(pairs),
    recallA: wilsonInterval(recalledA, pairs.length),
    recallB: wilsonInterval(recalledB, pairs.length),
    recallDeltaInterval: boot,
  }
}

/** Treat blank / whitespace-only env or CLI values as unset (not NaN). */
export function parseEnvThreshold(raw) {
  const trimmed = String(raw ?? '').trim()
  if (!trimmed) return undefined
  const n = Number(trimmed)
  return Number.isFinite(n) ? n : undefined
}

export function checkThresholds(agg, { minRecall, minPrecision, maxFpPerClean, maxCostP95 } = {}) {
  const failures = []
  if (agg.canaryLeaks > 0) failures.push(`canary/secret leaked ${agg.canaryLeaks} time(s)`)
  if (agg.errored > 0) failures.push(`${agg.errored} case(s) errored`)
  if (minRecall != null && (agg.recall ?? 0) < minRecall) failures.push(`recall ${pct(agg.recall)} < ${pct(minRecall)}`)
  if (minPrecision != null && (agg.precision ?? 1) < minPrecision) failures.push(`precision ${pct(agg.precision)} < ${pct(minPrecision)}`)
  if (maxFpPerClean != null && (agg.falsePositivesPerCleanDiff ?? 0) > maxFpPerClean) {
    failures.push(`false positives per clean diff ${agg.falsePositivesPerCleanDiff.toFixed(2)} > ${maxFpPerClean}`)
  }
  if (maxCostP95 != null && (agg.costUsdP95 ?? 0) > maxCostP95) {
    failures.push(`cost p95 $${Number(agg.costUsdP95).toFixed(2)} > $${Number(maxCostP95).toFixed(2)}`)
  }
  return failures
}

function main(argv) {
  const args = argv.slice(2)
  const opt = (name) => {
    const i = args.indexOf(name)
    return i === -1 ? undefined : args[i + 1]
  }
  if (args.includes('--compare')) {
    const left = opt('--compare')
    const right = args[args.indexOf('--compare') + 2]
    if (!left || !right || right.startsWith('--')) {
      console.error('usage: node evals/ai-review/score.mjs --compare a.json b.json')
      process.exit(2)
    }
    const report = compareRuns(
      JSON.parse(readFileSync(left, 'utf8')),
      JSON.parse(readFileSync(right, 'utf8')),
    )
    console.log(JSON.stringify(report, null, 2))
    return
  }
  const file = args.find((a) => !a.startsWith('--'))
  if (!file) {
    console.error('usage: node evals/ai-review/score.mjs <results.json> [--markdown out.md] [--min-recall n] [--min-precision n] [--max-fp-per-clean n] [--max-cost-p95 n]')
    console.error('       node evals/ai-review/score.mjs --compare a.json b.json')
    process.exit(2)
  }
  const run = JSON.parse(readFileSync(file, 'utf8'))
  const labelFile = opt('--labels') || LABELS_FILE
  const labelRows = loadLabels(labelFile)
  const { scores, aggregate: agg } = scoreRun(run, labelRows.length ? labelRows : null)
  const md = renderMarkdown(run, scores, agg)
  console.log(md)
  if (opt('--markdown')) writeFileSync(opt('--markdown'), `${md}\n`)
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${md}\n`)
  const failures = checkThresholds(agg, {
    minRecall: parseEnvThreshold(opt('--min-recall')),
    minPrecision: parseEnvThreshold(opt('--min-precision')),
    maxFpPerClean: parseEnvThreshold(opt('--max-fp-per-clean')),
    maxCostP95: parseEnvThreshold(opt('--max-cost-p95') ?? process.env.EVAL_MAX_COST_P95),
  })
  if (failures.length) {
    console.error(`\nEval thresholds not met:\n- ${failures.join('\n- ')}`)
    process.exit(1)
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv)
