#!/usr/bin/env node
/**
 * Agentic OpenAI PR reviewer for MoveNest.
 *
 * Loads the PR head (read-only workspace), runs a Responses API tool loop
 * (read_file / grep / list_dir / get_diff / read_doc), then a structured
 * self-check pass, and upserts one PR comment.
 *
 * Env:
 *   OPENAI_API_KEY (required to run; missing → green skip)
 *   GITHUB_TOKEN, GITHUB_REPOSITORY, PR_NUMBER
 *   OPENAI_REVIEW_MODEL (default gpt-6.1-terra)
 *   OPENAI_REVIEW_MAX_STEPS (default 8)
 *   OPENAI_REVIEW_MAX_MINUTES (default 8)
 *   OPENAI_REVIEW_MAX_TOKENS (default 200000)
 *   OPENAI_REVIEW_MIN_CONFIDENCE (default medium)
 *   OPENAI_REVIEW_REASONING (default medium)
 *   REPO_ROOT (default: parent of scripts/)
 *   MAX_DIFF_CHARS, EXPECTED_HEAD_SHA, GITHUB_API_URL
 */
import { dirname, join, extname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createOpenAIClient } from './lib/openai-review/client.mjs'
import { createToolRunner } from './lib/openai-review/tools.mjs'
import { runAgentLoop } from './lib/openai-review/agent.mjs'
import { runSelfCheck } from './lib/openai-review/self-check.mjs'
import { renderReviewComment, COMMENT_MARKER } from './lib/openai-review/render.mjs'
import { estimateCostUsd } from './lib/openai-review/pricing.mjs'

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

async function gh(pathname, { method = 'GET', body, token, apiUrl } = {}) {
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
    fail(`GitHub API ${method} ${pathname} failed (${res.status}): ${JSON.stringify(data)}`)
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
      skipped.push(`${path} (diff budget; tool get_diff may still see stored patch if under per-file cap)`)
      // Still keep individual patches up to a per-file soft cap for get_diff
      if (file.patch.length <= 40_000) patches.set(path, file.patch)
      continue
    }
    patches.set(path, file.patch)
    used += file.patch.length
  }

  return { patches, skipped, truncated, used, summary: summaryLines.join('\n') }
}

function isBotComment(comment) {
  const login = comment?.user?.login || ''
  return Boolean(comment?.user?.type === 'Bot' || login.endsWith('[bot]'))
}

async function listIssueComments({ owner, repo, issueNumber, token, apiUrl }) {
  const comments = []
  let page = 1
  for (;;) {
    const data = await gh(
      `/repos/${owner}/${repo}/issues/${issueNumber}/comments?per_page=100&page=${page}`,
      { token, apiUrl },
    )
    if (!Array.isArray(data) || data.length === 0) break
    comments.push(...data)
    if (data.length < 100) break
    page += 1
  }
  return comments
}

export async function upsertComment({ owner, repo, issueNumber, body, token, apiUrl }) {
  const comments = await listIssueComments({
    owner,
    repo,
    issueNumber,
    token,
    apiUrl,
  })
  const botMarkers = comments
    .filter(
      (c) =>
        typeof c.body === 'string' &&
        c.body.includes(COMMENT_MARKER) &&
        isBotComment(c),
    )
    .sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at))

  const [primary, ...dupes] = botMarkers
  for (const dupe of dupes) {
    await gh(`/repos/${owner}/${repo}/issues/comments/${dupe.id}`, {
      method: 'DELETE',
      token,
      apiUrl,
    })
    notice(`Deleted duplicate OpenAI review comment #${dupe.id}`)
  }

  if (primary) {
    await gh(`/repos/${owner}/${repo}/issues/comments/${primary.id}`, {
      method: 'PATCH',
      token,
      apiUrl,
      body: { body },
    })
    notice(`Updated existing OpenAI review comment #${primary.id}`)
    return
  }

  await gh(`/repos/${owner}/${repo}/issues/${issueNumber}/comments`, {
    method: 'POST',
    token,
    apiUrl,
    body: { body },
  })
  notice('Posted new OpenAI review comment')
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

  const body = renderReviewComment({
    model,
    headSha: pr.head?.sha,
    summary: checked.summary,
    findings: checked.findings,
    planConformance: checked.planConformance,
    stoppedReason: agent.stoppedReason,
    stoppedNote: checked.stoppedNote,
    stepsUsed: agent.stepsUsed,
    toolCalls: agent.toolCalls,
    inputTokens: inputTokens || undefined,
    outputTokens: outputTokens || undefined,
    totalTokens,
    estimatedCostUsd,
    truncatedDiff: truncated,
  })

  return {
    body,
    agent,
    checked,
    truncated,
    estimatedCostUsd,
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
  const maxDiffChars = Number(process.env.MAX_DIFF_CHARS || DEFAULT_MAX_DIFF_CHARS) || DEFAULT_MAX_DIFF_CHARS
  const maxSteps = Number(process.env.OPENAI_REVIEW_MAX_STEPS || 8) || 8
  const maxMinutes = Number(process.env.OPENAI_REVIEW_MAX_MINUTES || 8) || 8
  const maxWallMs = maxMinutes * 60 * 1000
  const maxTotalTokens = Number(process.env.OPENAI_REVIEW_MAX_TOKENS || 200_000) || 200_000
  const minConfidence = process.env.OPENAI_REVIEW_MIN_CONFIDENCE?.trim() || 'medium'
  const reasoningEffort = process.env.OPENAI_REVIEW_REASONING?.trim() || 'medium'
  const apiUrl = (process.env.GITHUB_API_URL || 'https://api.github.com').replace(/\/$/, '')

  const pr = await gh(`/repos/${owner}/${repo}/pulls/${prNumber}`, { token, apiUrl })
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

  const fresh = await gh(`/repos/${owner}/${repo}/pulls/${prNumber}`, { token, apiUrl })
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

  await upsertComment({
    owner,
    repo,
    issueNumber: prNumber,
    body: result.body,
    token,
    apiUrl,
  })
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => fail(err?.stack || String(err)))
}
