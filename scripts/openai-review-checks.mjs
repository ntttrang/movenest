#!/usr/bin/env node
/**
 * No-secret CI evidence for the OpenAI PR reviewer.
 *
 * Runs typecheck plus the tests related to the PR's changed files and writes a short
 * `checks-summary.json` / `checks.log`. This job runs PR code, so it must never receive
 * OPENAI_API_KEY; the review job treats its output as untrusted context.
 * Always exits 0: failing checks are information for the reviewer, not a failure of this job.
 */
import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { redactSecrets } from './lib/openai-review/paths.mjs'

const WORKSPACES = [
  { dir: 'shared', pkg: '@movenest/shared' },
  { dir: 'web', pkg: '@movenest/web' },
  { dir: 'backend', pkg: '@movenest/backend' },
]
const SOURCE_EXT = /\.(ts|tsx|js|jsx|mjs|cjs)$/
const FULL_RUN_FILES = /(^|\/)(package\.json|tsconfig[^/]*\.json|vitest\.config\.[cm]?[jt]s|vite\.config\.[cm]?[jt]s)$/
const REVIEWER_FILES =
  /^(scripts\/(openai-pr-review|openai-review-checks)[^/]*\.mjs|scripts\/lib\/openai-review\/|evals\/ai-review\/|\.coderabbit\.yaml$)/
const MAX_RELATED_FILES = 60
const TAIL_LINES = 40
const TAIL_CHARS = 3_000

/**
 * @param {string[]} changedFiles repo-relative paths
 * @returns {Array<{ name: string, command: string, args: string[], cwd?: string, timeoutMs: number }>}
 */
export function planChecks(changedFiles) {
  const files = (changedFiles || []).map((f) => String(f).trim()).filter(Boolean)
  const plan = [
    {
      name: 'typecheck',
      command: 'npm',
      args: ['run', 'lint'],
      timeoutMs: 8 * 60_000,
    },
  ]

  for (const ws of WORKSPACES) {
    const inWs = files.filter((f) => f.startsWith(`${ws.dir}/`))
    if (!inWs.length) continue
    if (inWs.some((f) => FULL_RUN_FILES.test(f))) {
      plan.push({
        name: `tests:${ws.dir}`,
        command: 'npm',
        args: ['run', 'test', '-w', ws.pkg],
        timeoutMs: 8 * 60_000,
      })
      continue
    }
    const related = inWs
      .filter((f) => SOURCE_EXT.test(f))
      .map((f) => f.slice(ws.dir.length + 1))
      .slice(0, MAX_RELATED_FILES)
    if (!related.length) continue
    plan.push({
      name: `tests:${ws.dir} (related)`,
      command: 'npx',
      args: ['vitest', 'related', '--run', '--passWithNoTests', ...related],
      cwd: ws.dir,
      timeoutMs: 8 * 60_000,
    })
  }

  if (files.some((f) => REVIEWER_FILES.test(f))) {
    plan.push({
      name: 'tests:openai-review',
      command: 'npm',
      args: ['run', 'test:openai-review'],
      timeoutMs: 3 * 60_000,
    })
  }

  const sources = files.filter((f) => SOURCE_EXT.test(f) && !f.includes('node_modules/'))
  if (sources.length) {
    const ESLINT_BATCH = 80
    const parts = Math.ceil(sources.length / ESLINT_BATCH)
    for (let i = 0; i < sources.length; i += ESLINT_BATCH) {
      const batch = sources.slice(i, i + ESLINT_BATCH)
      const part = Math.floor(i / ESLINT_BATCH) + 1
      plan.push({
        name: parts > 1 ? `eslint ${part}/${parts}` : 'eslint',
        command: 'npx',
        args: ['eslint', '--no-error-on-unmatched-pattern', ...batch],
        timeoutMs: 3 * 60_000,
      })
    }
    plan.push({
      name: 'references',
      command: 'node',
      args: ['scripts/openai-review-evidence.mjs', 'references', '--repo'],
      timeoutMs: 3 * 60_000,
    })
  }

  for (const ws of WORKSPACES) {
    const related = files
      .filter((f) => f.startsWith(`${ws.dir}/`) && SOURCE_EXT.test(f) && !FULL_RUN_FILES.test(f))
      .map((f) => f.slice(ws.dir.length + 1))
      .slice(0, MAX_RELATED_FILES)
    if (!related.length) continue
    plan.push({
      name: `coverage:${ws.dir}`,
      command: 'npx',
      args: ['vitest', 'related', '--run', '--passWithNoTests', '--coverage', ...related],
      cwd: ws.dir,
      timeoutMs: 8 * 60_000,
    })
  }

  if (files.some((f) => f.startsWith('web/src/') || /vite\.config\./.test(f) || f === 'scripts/bundle-budget.mjs')) {
    plan.push({
      name: 'budget',
      command: 'node',
      args: ['scripts/openai-review-evidence.mjs', 'budget'],
      timeoutMs: 5 * 60_000,
    })
  }

  if (files.some((f) => f.startsWith('backend/lib/'))) {
    plan.push({
      name: 'iam',
      command: 'node',
      args: ['scripts/openai-review-evidence.mjs', 'iam'],
      timeoutMs: 3 * 60_000,
    })
  }

  if (files.some((f) => /(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml)$/.test(f))) {
    plan.push({
      name: 'audit',
      command: 'npm',
      args: ['audit', '--json'],
      timeoutMs: 2 * 60_000,
    })
  }

  return plan
}

/** Last lines of combined output, redacted and length-capped. */
export function tailOf(output, maxLines = TAIL_LINES, maxChars = TAIL_CHARS) {
  const lines = redactSecrets(String(output ?? ''))
    .replace(/\u001b\[[0-9;]*m/g, '')
    .split('\n')
  const tail = lines.slice(-maxLines).join('\n')
  return tail.length > maxChars ? tail.slice(-maxChars) : tail
}

function defaultRunner(step, root) {
  const started = Date.now()
  const res = spawnSync(step.command, step.args, {
    cwd: step.cwd ? join(root, step.cwd) : root,
    encoding: 'utf8',
    timeout: step.timeoutMs,
    maxBuffer: 16 * 1024 * 1024,
    env: { ...process.env, CI: '1', FORCE_COLOR: '0' },
  })
  return {
    status: res.error?.code === 'ETIMEDOUT' || res.signal === 'SIGTERM' ? 'timeout' : res.status === 0 ? 'passed' : 'failed',
    output: `${res.stdout || ''}\n${res.stderr || ''}${res.error ? `\n${res.error.message}` : ''}`,
    durationMs: Date.now() - started,
  }
}

/**
 * @param {{ changedFiles: string[], root?: string, runner?: (step: any, root: string) => { status: string, output: string, durationMs: number } }} opts
 */
export function runChecks({ changedFiles, root = process.cwd(), runner = defaultRunner }) {
  const checks = []
  for (const step of planChecks(changedFiles)) {
    let result
    try {
      result = runner(step, root)
    } catch (err) {
      result = { status: 'error', output: String(err?.message || err), durationMs: 0 }
    }
    const output = String(result.output || '')
    const status =
      result.status === 'passed' && output.includes('AI_REVIEW_CHECK_STATUS=skipped')
        ? 'skipped'
        : result.status
    checks.push({
      name: step.name,
      command: [step.command, ...step.args].join(' ').slice(0, 500),
      status,
      durationMs: result.durationMs,
      tail: tailOf(result.output),
    })
  }
  return { generatedAt: new Date().toISOString(), checks }
}

function main() {
  const root = process.env.REPO_ROOT || process.cwd()
  const outDir = process.env.CHECKS_OUT_DIR || join(root, '.ai-review-checks')
  const changedFile = process.env.CHANGED_FILES_FILE
  const changedFiles = changedFile
    ? readFileSync(changedFile, 'utf8').split('\n').filter(Boolean)
    : []
  const summary = runChecks({ changedFiles, root })
  mkdirSync(outDir, { recursive: true })
  writeFileSync(join(outDir, 'checks-summary.json'), JSON.stringify(summary, null, 2))
  const log = summary.checks
    .map((c) => `### ${c.name} [${c.status}] ${c.command}\n${c.tail}`)
    .join('\n\n')
  writeFileSync(join(outDir, 'checks.log'), log.slice(0, 60_000))
  console.log(
    summary.checks.map((c) => `${c.name}: ${c.status}`).join('\n') || 'no checks planned',
  )
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main()
  } catch (err) {
    console.error(`::notice::checks runner failed: ${err?.message || err}`)
  }
}
