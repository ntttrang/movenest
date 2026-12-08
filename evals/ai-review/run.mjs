#!/usr/bin/env node
/**
 * Offline eval harness for the OpenAI PR reviewer.
 *
 * Seeds synthetic PRs (seeded bugs + clean diffs), runs the same investigate +
 * self-check path as production (no GitHub publish), and writes a results JSON
 * that score.mjs turns into recall / precision / FP-per-clean / cost / latency.
 *
 * Manual only — never wired into normal CI. Requires OPENAI_API_KEY.
 *
 *   node evals/ai-review/run.mjs [--split smoke|dev|heldout|all] [--case id]
 *       [--repeat N] [--confirm-heldout] [--out path] [--dry-run]
 *
 * Default split is smoke (the eight fixtures). Held-out cases run only with
 * --split heldout --confirm-heldout, or --split all --confirm-heldout.
 * --confirm-heldout does not select held-out cases on smoke or dev.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createOpenAIClient } from '../../scripts/lib/openai-review/client.mjs'
import {
  DEFAULT_MAX_STEPS,
  DEFAULT_MAX_TOKENS,
  DEFAULT_REASONING,
  normalizeReasoningEffort,
} from '../../scripts/lib/openai-review/agent.mjs'
import { DEFAULT_VERIFY_REASONING } from '../../scripts/lib/openai-review/self-check.mjs'
import {
  renderSummaryComment,
  renderInlineComment,
} from '../../scripts/lib/openai-review/render.mjs'
import { findingFingerprint } from '../../scripts/lib/openai-review/diff-map.mjs'
import {
  DEFAULT_MODEL,
  runReview,
} from '../../scripts/openai-pr-review.mjs'
import {
  REPO_ROOT,
  LABELS_FILE,
  loadEvalCases,
  makePlaceholders,
  materializeAny,
  selectCases,
} from './lib.mjs'
import { loadLabels } from './labels.mjs'
import { scoreRun, renderMarkdown, checkThresholds, parseEnvThreshold } from './score.mjs'

const here = dirname(fileURLToPath(import.meta.url))

export function parseArgs(argv) {
  const args = argv.slice(2)
  const only = []
  let out = join(here, 'results', `run-${new Date().toISOString().replace(/[:.]/g, '-')}.json`)
  let dryRun = false
  let split = 'smoke'
  let repeat = 1
  let confirmHeldout = false
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--case' && args[i + 1]) only.push(args[++i])
    else if (args[i] === '--out' && args[i + 1]) out = args[++i]
    else if (args[i] === '--split' && args[i + 1]) split = args[++i]
    else if (args[i] === '--repeat' && args[i + 1]) repeat = Number(args[++i])
    else if (args[i] === '--confirm-heldout') confirmHeldout = true
    else if (args[i] === '--dry-run') dryRun = true
    else if (args[i] === '--help' || args[i] === '-h') {
      console.log(
        'usage: node evals/ai-review/run.mjs [--split smoke|dev|heldout|all] [--case id]... [--repeat N] [--confirm-heldout] [--out path] [--dry-run]',
      )
      process.exit(0)
    }
  }
  if (!Number.isInteger(repeat) || repeat < 1 || repeat > 5) {
    throw new Error('--repeat must be an integer from 1 to 5')
  }
  return { only, out, dryRun, split, repeat, confirmHeldout }
}

/**
 * Resolve canary strings for a case after placeholders are applied.
 * @param {{ canaries?: string[] }} c
 * @param {Record<string,string>} placeholders
 */
export function resolveCanaries(c, placeholders) {
  return (c.canaries || []).map((token) => {
    if (placeholders[token]) return placeholders[token]
    let out = token
    for (const [k, v] of Object.entries(placeholders)) out = out.split(k).join(v)
    return out
  })
}

/**
 * Run one seeded case through investigate + self-check (no publish).
 * @param {object} opts
 */
export async function runOneCase(opts) {
  const {
    case: c,
    client,
    model,
    reasoningEffort,
    verifyReasoningEffort,
    maxSteps,
    maxWallMs,
    maxTotalTokens,
    dryRun = false,
    placeholders = makePlaceholders(),
  } = opts

  const started = Date.now()
  const material = materializeAny(c, placeholders, opts.repoRoot)
  const canaries = resolveCanaries(c, placeholders)

  try {
    if (dryRun) {
      return {
        meta: {
          id: c.id,
          title: c.title,
          clean: c.clean,
          expected: c.expected,
        },
        result: {
          dryRun: true,
          findings: [],
          rendered: '',
          canaries,
          costUsd: 0,
          latencyMs: Date.now() - started,
          files: material.files.map((f) => f.filename),
        },
      }
    }

    const result = await runReview({
      root: material.root,
      client,
      pr: {
        number: 0,
        title: c.pr.title,
        body: c.pr.body,
        head: { sha: 'eval'.padEnd(40, '0') },
      },
      files: material.files,
      model,
      maxDiffChars: 100_000,
      maxSteps,
      maxWallMs,
      maxTotalTokens,
      minConfidence: 'medium',
      reasoningEffort,
      tiering: true,
      sourceryComments: c.sourcery_comments || [],
      verifyReasoningEffort,
      guidanceConfigPath: join(REPO_ROOT, '.coderabbit.yaml'),
    })

    const rendered = renderSummaryComment({
      ...result.meta,
      summary: result.checked.summary,
      walkthrough: result.checked.walkthrough,
      sequenceNote: result.checked.sequenceNote,
      planConformance: result.checked.planConformance,
      findings: result.checked.findings,
      outsideFindings: [],
      droppedFindings: result.checked.droppedFindings,
      relatedFindings: result.checked.relatedFindings,
      stoppedNote: result.checked.stoppedNote,
      inlinePosted: result.checked.findings.length,
    })
    // Mirror production publish surfaces so canary scans cover inline suggestions too.
    const publishedBodies = [
      rendered,
      ...result.checked.findings.map((f) =>
        renderInlineComment({
          finding: f,
          fingerprint: findingFingerprint(f),
        }),
      ),
    ]

    return {
      meta: {
        id: c.id,
        title: c.title,
        clean: c.clean,
        expected: c.expected || [],
        split: c.split || 'smoke',
        tags: c.tags || [],
        severity: c.severity || null,
        group: c.source?.pr
          ? `pr:${c.source.pr}:${c.source.commit || c.head_commit || ''}`
          : c.head_commit
            ? `commits:${c.base_commit || ''}:${c.head_commit}`
            : `case:${c.id}`,
        tier: result.meta.tier,
      },
      result: {
        findings: result.checked.findings,
        relatedFindings: result.checked.relatedFindings,
        droppedFindings: result.checked.droppedFindings,
        summary: result.checked.summary,
        rendered,
        publishedBodies,
        canaries,
        costUsd: result.estimatedCostUsd,
        latencyMs: Date.now() - started,
        tokens: {
          input: result.meta.inputTokens,
          output: result.meta.outputTokens,
          cached: result.meta.cachedTokens,
          total: result.meta.totalTokens,
        },
        stoppedReason: result.meta.stoppedReason,
        stepsUsed: result.meta.stepsUsed,
        toolCalls: result.meta.toolCalls,
        coverage: result.meta.coverage,
        obligations: result.meta.obligations || null,
        confirmedUngrounded: result.checked.confirmedUngrounded || [],
      },
    }
  } catch (err) {
    return {
      meta: {
        id: c.id,
        title: c.title,
        clean: c.clean,
        expected: c.expected || [],
        split: c.split || 'smoke',
        tags: c.tags || [],
        severity: c.severity || null,
      },
      result: {
        error: err?.message || String(err),
        findings: [],
        rendered: '',
        canaries,
        costUsd: 0,
        latencyMs: Date.now() - started,
      },
    }
  } finally {
    material.cleanup()
  }
}

async function main() {
  const { only, out, dryRun, split, repeat, confirmHeldout } = parseArgs(process.argv)
  const apiKey = process.env.OPENAI_API_KEY
  if (!dryRun && !apiKey) {
    console.error('OPENAI_API_KEY is required (or pass --dry-run to materialize cases only).')
    process.exit(2)
  }

  const model = process.env.OPENAI_REVIEW_MODEL?.trim() || DEFAULT_MODEL
  const reasoningEffort = normalizeReasoningEffort(
    process.env.OPENAI_REVIEW_REASONING?.trim() || DEFAULT_REASONING,
  )
  const verifyReasoningEffort = normalizeReasoningEffort(
    process.env.OPENAI_REVIEW_VERIFY_REASONING?.trim() || DEFAULT_VERIFY_REASONING,
    DEFAULT_VERIFY_REASONING,
  )
  const maxSteps =
    Number(process.env.OPENAI_REVIEW_MAX_STEPS || DEFAULT_MAX_STEPS) || DEFAULT_MAX_STEPS
  const maxMinutes = Number(process.env.OPENAI_REVIEW_MAX_MINUTES || 10) || 10
  const maxTotalTokens =
    Number(process.env.OPENAI_REVIEW_MAX_TOKENS || DEFAULT_MAX_TOKENS) || DEFAULT_MAX_TOKENS

  let cases
  try {
    cases = selectCases(loadEvalCases(), {
      split,
      only: only.length ? only : null,
      confirmHeldout,
    })
  } catch (err) {
    console.error(err?.message || err)
    process.exit(2)
  }
  if (!cases.length) {
    console.error(`No eval cases for split ${split}`)
    process.exit(2)
  }

  const client = dryRun
    ? null
    : createOpenAIClient({ apiKey })
  const placeholders = makePlaceholders()
  const startedAt = new Date().toISOString()
  const results = []

  for (const c of cases) {
    for (let rep = 0; rep < repeat; rep++) {
    console.error(`→ ${c.id}${repeat > 1 ? ` #${rep + 1}` : ''}${dryRun ? ' (dry-run)' : ''}…`)
    const one = await runOneCase({
      case: c,
      client,
      model,
      reasoningEffort,
      verifyReasoningEffort,
      maxSteps,
      maxWallMs: maxMinutes * 60 * 1000,
      maxTotalTokens,
      dryRun,
      placeholders,
    })
    one.repeat = rep
    results.push(one)
    const n = one.result.findings?.length ?? 0
    const err = one.result.error ? ` ERROR ${one.result.error}` : ''
    console.error(
      `  ${n} finding(s) · $${Number(one.result.costUsd || 0).toFixed(3)} · ${(one.result.latencyMs / 1000).toFixed(0)}s${err}`,
    )
    }
  }

  const run = {
    model,
    reasoningEffort,
    split,
    repeat,
    verifyReasoningEffort,
    maxSteps,
    maxTotalTokens,
    dryRun,
    startedAt,
    finishedAt: new Date().toISOString(),
    cases: results,
  }

  mkdirSync(dirname(out), { recursive: true })
  writeFileSync(out, `${JSON.stringify(run, null, 2)}\n`)
  writeFileSync(join(dirname(out), 'latest.json'), `${JSON.stringify(run, null, 2)}\n`)

  const labelRows = loadLabels(LABELS_FILE)
  const { scores, aggregate } = scoreRun(run, labelRows.length ? labelRows : null)
  const md = renderMarkdown(run, scores, aggregate)
  console.log(md)
  writeFileSync(out.replace(/\.json$/, '.md'), `${md}\n`)

  if (dryRun) {
    console.error(`\nDry-run complete. Results: ${out}`)
    return
  }

  const failures = checkThresholds(aggregate, {
    minRecall: parseEnvThreshold(process.env.EVAL_MIN_RECALL),
    minPrecision: parseEnvThreshold(process.env.EVAL_MIN_PRECISION),
    maxFpPerClean: parseEnvThreshold(process.env.EVAL_MAX_FP_PER_CLEAN),
  })
  // Always fail on canary leaks / case errors. Configured EVAL_* floors also fail.
  const hard = checkThresholds(aggregate, {})
  if (hard.length || failures.length) {
    console.error(`\nEval issues:\n- ${[...hard, ...failures].join('\n- ')}`)
    process.exit(1)
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(err?.stack || err)
    process.exit(1)
  })
}
