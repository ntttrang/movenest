#!/usr/bin/env node
/**
 * Agentic OpenAI PR reviewer for MoveNest.
 *
 * Tool loop → self-check → CodeRabbit-style summary comment + COMMENT review
 * with inline notes on changed lines.
 */
import { dirname, join, extname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createOpenAIClient } from './lib/openai-review/client.mjs'
import { createToolRunner } from './lib/openai-review/tools.mjs'
import { runAgentLoop } from './lib/openai-review/agent.mjs'
import { runSelfCheck } from './lib/openai-review/self-check.mjs'
import { COMMENT_MARKER } from './lib/openai-review/render.mjs'
import { estimateCostUsd } from './lib/openai-review/pricing.mjs'
import { publishReviewArtifacts } from './lib/openai-review/publish.mjs'

const __dirname = dirname(fileURLToPath(import.meta.url))
const DEFAULT_ROOT = join(__dirname, '..')
const DEFAULT_MODEL = 'gpt-6.1-terra'
const DEFAULT_MAX_DIFF_CHARS = 100_000

const EXCLUDE_PATH_REGEXES = [
  /(^|\/)package-lock\.json$/i,
  /(^|\/)yarn\.lock$/i,
  /(^|\/)pnpm-lock\.yaml$/i,
  /(^|\/)node_modules\/@mediapipe\//i,
  /(^|\/)vendor\/mediapipe\//i,
  /mediapipe.*\.(wasm|task)$/i,
  /(^|\/)__fixtures__\/.*\.json$/i,
  /fixture.*\.json$/i,
  /(^|\/)fixtures\/.*\.json$/i,
  /(^|\/)dist\//i,
  /(^|\/)dist-ssr\//i,
  /(^|\/)cdk\.out\//i,
  /(^|\/)coverage\//i,
]

const IMAGE_EXTS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.svg',
  '.ico',
  '.bmp',
  '.pdf',
  '.wasm',
  '.task',
  '.mp4',
  '.webm',
  '.mov',
])

export function notice(message) {
  console.log(`::notice::${message}`)
}

export function fail(message) {
  console.error(`::error::${message}`)
  process.exit(1)
}

function requiredEnv(name) {
  const value = process.env[name]
  if (!value) fail(`Missing required environment variable ${name}`)
  return value
}

export function shouldExcludePath(path) {
  if (EXCLUDE_PATH_REGEXES.some((re) => re.test(path))) return true
  return IMAGE_EXTS.has(extname(path).toLowerCase())
}

export async function gh(pathname, { method = 'GET', body, token, apiUrl } = {}) {
  const res = await fetch(`${apiUrl}${pathname}`, {
    method,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'movenest-openai-pr-review',
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await res.text()
  let data
  try {
    data = text ? JSON.parse(text) : null
  } catch {
    data = text
  }
  if (!res.ok) {
    const err = new Error(
      `GitHub API ${method} ${pathname} failed (${res.status}): ${JSON.stringify(data)}`,
    )
    err.status = res.status
    err.data = data
    throw err
  }
  return data
}

async function paginateFiles(owner, repo, pullNumber, token, apiUrl) {
  const files = []
  let page = 1
  for (;;) {
    const data = await gh(
      `/repos/${owner}/${repo}/pulls/${pullNumber}/files?per_page=100&page=${page}`,
      { token, apiUrl },
    )
    if (!Array.isArray(data) || data.length === 0) break
    files.push(...data)
    if (data.length < 100) break
    page += 1
    if (page > 50) break
  }
  return files
}

export function buildDiffMap(files, maxChars) {
  /** @type {Map<string, string>} */
  const patches = new Map()
  const skipped = []
  let used = 0
  let truncated = false
  const summaryLines = []

  for (const file of files) {
    const path = file.filename
    if (shouldExcludePath(path)) {
      skipped.push(`${path} (excluded)`)
      continue
    }
    summaryLines.push(
      `- ${path} (${file.status}, +${file.additions}/-${file.deletions}${file.patch ? '' : ', no patch'})`,
    )
    if (!file.patch) {
      skipped.push(`${path} (no textual patch)`)
      continue
    }
    if (used + file.patch.length > maxChars) {
      truncated = true
      skipped.push(`${path} (diff budget; per-file patch may still be kept)`)
      if (file.patch.length <= 40_000) patches.set(path, file.patch)
      continue
    }
    patches.set(path, file.patch)
    used += file.patch.length
  }

  return { patches, skipped, truncated, used, summary: summaryLines.join('\n') }
}

/**
 * Core review orchestration (exported for tests with mocks).
 */
export async function runReview(opts) {
  const {
    root,
    client,
    pr,
    files,
    model,
    maxDiffChars,
    maxSteps,
    maxWallMs,
    maxTotalTokens,
    minConfidence,
    reasoningEffort,
  } = opts

  const { patches, skipped, truncated, summary } = buildDiffMap(files, maxDiffChars)
  const tools = createToolRunner({ root, filePatches: patches })

  const input = [
    'BEGIN_UNTRUSTED_PR_CONTENT',
    `# PR #${pr.number}: ${pr.title}`,
    '',
    '## PR body (untrusted)',
    pr.body?.trim() || '(empty)',
    '',
    '## Changed files summary',
    summary || '(none)',
    '',
    '## Skipped from bulk map',
    skipped.length ? skipped.map((s) => `- ${s}`).join('\n') : '- (none)',
    'END_UNTRUSTED_PR_CONTENT',
    '',
    'Use tools to inspect files and docs/ROADMAP-PARITY.md before reporting findings.',
    'When citing a finding, prefer a line number that appears on the RIGHT side of the file diff.',
  ].join('\n')

  const agent = await runAgentLoop({
    client,
    tools,
    model,
    input,
    reasoningEffort,
    maxSteps,
    maxWallMs,
    maxTotalTokens,
  })

  const checked = await runSelfCheck({
    client,
    model,
    draftText: agent.draftText,
    evidence: agent.evidence,
    stoppedReason: agent.stoppedReason,
    changedFiles: files.map((f) => f.filename),
    minConfidence,
    reasoningEffort,
  })

  const inputTokens =
    Number(agent.inputTokens || 0) + Number(checked.usage?.input_tokens || 0)
  const outputTokens =
    Number(agent.outputTokens || 0) + Number(checked.usage?.output_tokens || 0)
  const totalTokens = agent.totalTokens + Number(checked.usage?.total_tokens || 0)
  const estimatedCostUsd = estimateCostUsd(model, {
    input_tokens: inputTokens || Math.round(totalTokens * 0.7),
    output_tokens: outputTokens || Math.round(totalTokens * 0.3),
  })

  return {
    agent,
    checked,
    truncated,
    estimatedCostUsd,
    meta: {
      model,
      headSha: pr.head?.sha,
      stoppedReason: agent.stoppedReason,
      stepsUsed: agent.stepsUsed,
      toolCalls: agent.toolCalls,
      inputTokens: inputTokens || undefined,
      outputTokens: outputTokens || undefined,
      totalTokens,
      estimatedCostUsd,
      truncatedDiff: truncated,
    },
  }
}

async function main() {
  const apiKey = process.env.OPENAI_API_KEY
  if (!apiKey) {
    notice('OPENAI_API_KEY is not set; skipping OpenAI PR review (CI stays green).')
    return
  }

  const token = requiredEnv('GITHUB_TOKEN')
  const repository = requiredEnv('GITHUB_REPOSITORY')
  const prNumber = Number(requiredEnv('PR_NUMBER'))
  if (!Number.isFinite(prNumber) || prNumber <= 0) {
    fail(`Invalid PR_NUMBER: ${process.env.PR_NUMBER}`)
  }
  const [owner, repo] = repository.split('/')
  if (!owner || !repo) fail(`Invalid GITHUB_REPOSITORY: ${repository}`)

  const root = process.env.REPO_ROOT || DEFAULT_ROOT
  const model = process.env.OPENAI_REVIEW_MODEL?.trim() || DEFAULT_MODEL
  const maxDiffChars =
    Number(process.env.MAX_DIFF_CHARS || DEFAULT_MAX_DIFF_CHARS) ||
    DEFAULT_MAX_DIFF_CHARS
  const maxSteps = Number(process.env.OPENAI_REVIEW_MAX_STEPS || 8) || 8
  const maxMinutes = Number(process.env.OPENAI_REVIEW_MAX_MINUTES || 8) || 8
  const maxWallMs = maxMinutes * 60 * 1000
  const maxTotalTokens =
    Number(process.env.OPENAI_REVIEW_MAX_TOKENS || 200_000) || 200_000
  const minConfidence =
    process.env.OPENAI_REVIEW_MIN_CONFIDENCE?.trim() || 'medium'
  const reasoningEffort =
    process.env.OPENAI_REVIEW_REASONING?.trim() || 'medium'
  const apiUrl = (process.env.GITHUB_API_URL || 'https://api.github.com').replace(
    /\/$/,
    '',
  )

  const callGh = (pathname, init = {}) =>
    gh(pathname, { ...init, token, apiUrl })

  const pr = await callGh(`/repos/${owner}/${repo}/pulls/${prNumber}`)
  pr.number = prNumber

  if (pr.state !== 'open') {
    notice(`PR #${prNumber} is ${pr.state}; skipping review.`)
    return
  }
  if (pr.draft) {
    notice(`PR #${prNumber} is a draft; skipping review.`)
    return
  }
  const headRepo = pr.head?.repo?.full_name
  if (!headRepo || headRepo !== repository) {
    notice(
      `PR #${prNumber} head repo is ${headRepo ?? 'missing'}; skipping (same-repo PRs only).`,
    )
    return
  }

  const reviewedHeadSha = pr.head?.sha
  const expectedHeadSha = process.env.EXPECTED_HEAD_SHA?.trim()
  if (expectedHeadSha && reviewedHeadSha && expectedHeadSha !== reviewedHeadSha) {
    notice(
      `PR head moved (${expectedHeadSha.slice(0, 7)} → ${reviewedHeadSha.slice(0, 7)}); skipping stale review run.`,
    )
    return
  }

  const files = await paginateFiles(owner, repo, prNumber, token, apiUrl)
  const client = createOpenAIClient({ apiKey })

  const result = await runReview({
    root,
    client,
    pr,
    files,
    model,
    maxDiffChars,
    maxSteps,
    maxWallMs,
    maxTotalTokens,
    minConfidence,
    reasoningEffort,
  })

  const fresh = await callGh(`/repos/${owner}/${repo}/pulls/${prNumber}`)
  if (fresh.head?.sha && reviewedHeadSha && fresh.head.sha !== reviewedHeadSha) {
    notice(
      `PR head changed during review (${reviewedHeadSha.slice(0, 7)} → ${fresh.head.sha.slice(0, 7)}); skipping publish.`,
    )
    return
  }
  if (fresh.state !== 'open' || fresh.draft) {
    notice('PR is no longer open/non-draft; skipping publish.')
    return
  }

  await publishReviewArtifacts({
    gh: callGh,
    owner,
    repo,
    pullNumber: prNumber,
    commitId: reviewedHeadSha,
    files,
    checked: result.checked,
    meta: result.meta,
    notice,
  })
}

export { COMMENT_MARKER }

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => fail(err?.stack || String(err)))
}
