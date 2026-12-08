import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, rmSync, readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import {
  formatChecksSummary,
  loadChecksSummary,
} from './lib/openai-review/checks-summary.mjs'
import { planChecks, runChecks, tailOf } from './openai-review-checks.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const repoRoot = join(here, '..')

describe('no-secret checks job', () => {
  it('plans typecheck always and only the related tests for the touched workspaces', () => {
    const plan = planChecks([
      'web/src/engine/motion.ts',
      'web/src/engine/__tests__/motion.test.ts',
      'backend/package.json',
      'docs/AI-REVIEW.md',
      'scripts/lib/openai-review/agent.mjs',
    ])
    const names = plan.map((p) => p.name)
    assert.deepEqual(names, [
      'typecheck',
      'tests:web (related)',
      'tests:backend',
      'tests:openai-review',
      'eslint',
      'references',
      'coverage:web',
      'budget',
    ])
    const web = plan.find((p) => p.name === 'tests:web (related)')
    assert.equal(web.cwd, 'web')
    assert.deepEqual(web.args.slice(0, 4), ['vitest', 'related', '--run', '--passWithNoTests'])
    assert.ok(web.args.includes('src/engine/motion.ts'))
    assert.ok(!web.args.some((a) => a.startsWith('web/')))
    assert.deepEqual(planChecks(['docs/x.md']).map((p) => p.name), ['typecheck'])
    assert.deepEqual(
      planChecks(['backend/lib/stack.ts', 'package-lock.json']).map((p) => p.name),
      ['typecheck', 'tests:backend (related)', 'eslint', 'references', 'coverage:backend', 'iam', 'audit'],
    )
  })

  it('runChecks never throws, records status, and redacts/truncates tails', () => {
    const out = runChecks({
      changedFiles: ['web/src/a.ts'],
      root: '/nonexistent',
      runner: (step) => {
        if (step.name === 'typecheck') return { status: 'passed', output: 'ok', durationMs: 5 }
        if (step.name.startsWith('tests:web')) throw new Error('spawn failed sk-abcdefghijklmnopqrstuvwxyz')
        return { status: 'failed', output: 'x', durationMs: 1 }
      },
    })
    assert.deepEqual(out.checks.map((c) => c.status), ['passed', 'error', 'failed', 'failed', 'failed', 'failed'])
    assert.doesNotMatch(JSON.stringify(out), /sk-abcdefghijklmnopqrstuvwxyz/)
    const tail = tailOf(Array.from({ length: 500 }, (_, i) => `line ${i}`).join('\n'))
    assert.ok(tail.split('\n').length <= 40)
    assert.ok(tail.endsWith('line 499'))
  })

  it('formatChecksSummary trims, hides passing tails, and loadChecksSummary tolerates junk', () => {
    const { text, headline } = formatChecksSummary(
      {
        checks: [
          { name: 'typecheck', status: 'passed', command: 'npm run lint', durationMs: 3000, tail: 'noisy passing output' },
          { name: 'tests:web', status: 'failed', command: 'vitest', durationMs: 9000, tail: 'AssertionError: expected 2 to be 3\n' + 'z'.repeat(20_000) },
        ],
      },
      1_000,
    )
    assert.match(headline, /typecheck: passed · tests:web: failed/)
    assert.doesNotMatch(text, /noisy passing output/)
    assert.match(text, /AssertionError/)
    assert.ok(text.length <= 1_020)
    assert.deepEqual(loadChecksSummary('/nonexistent.json'), { text: '', headline: '' })
    const dir = mkdtempSync(join(tmpdir(), 'mn-chk-'))
    try {
      writeFileSync(join(dir, 'bad.json'), '{not json')
      assert.deepEqual(loadChecksSummary(join(dir, 'bad.json')), { text: '', headline: '' })
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('workflow shape', () => {
  const review = readFileSync(join(repoRoot, '.github', 'workflows', 'openai-pr-review.yml'), 'utf8')
  const checks = readFileSync(join(repoRoot, '.github', 'workflows', 'ai-review-checks.yml'), 'utf8')

  it('checks workflow has no OpenAI key; the review workflow is workflow_run only', () => {
    assert.doesNotMatch(checks, /OPENAI_API_KEY/)
    assert.match(review, /workflow_run:/)
    assert.doesNotMatch(review, /^\s*pull_request:/m)
    assert.doesNotMatch(review, /^\s*issue_comment:/m)
    assert.doesNotMatch(review, /^\s*workflow_dispatch:/m)
    assert.match(review, /timeout-minutes: 20/)
    assert.doesNotMatch(review, /^\s*pull_request_target:/m)
    assert.doesNotMatch(checks, /^\s*pull_request_target:/m)
  })

  it('never copies the PR-head reviewer into the credentialed trusted path', () => {
    assert.doesNotMatch(review, /cp scripts\/openai-pr-review\.mjs/)
    assert.doesNotMatch(review, /using workspace copy for bootstrap/)
    assert.match(review, /Trusted OpenAI reviewer is not on/)
    assert.match(review, /skipping credentialed review/)
    assert.match(review, /persist-credentials: false/)
  })

  it('/ai-review triggers only when the comment starts with it', () => {
    assert.doesNotMatch(checks, /contains\(github\.event\.comment\.body, '\/ai-review'\)/)
    assert.equal((checks.match(/startsWith\(github\.event\.comment\.body, '\/ai-review'\)/g) || []).length, 2)
    assert.equal((review.match(/startsWith\(github\.event\.comment\.body, '\/ai-review'\)/g) || []).length, 0)
  })
})

describe('review artifact', () => {
  it('accepts a v1 manifest and rejects oversized, forged, or unexpected fields', async () => {
    const { validateReviewArtifact } = await import('./lib/openai-review/artifact.mjs')
    const sha = 'a'.repeat(40)
    const good = validateReviewArtifact(
      JSON.stringify({
        version: 1,
        pr_number: '17',
        head_sha: sha,
        review_mode: 'incremental',
        tier_hint: 'deep',
        event_name: 'pull_request',
        base_sha: 'b'.repeat(40),
      }),
    )
    assert.equal(good.ok, true)
    assert.equal(good.manifest.pr_number, '17')
    assert.equal(good.manifest.review_mode, 'incremental')
    assert.equal(validateReviewArtifact('{"version":1}').ok, false)
    assert.equal(validateReviewArtifact('not-json').ok, false)
    assert.equal(
      validateReviewArtifact(JSON.stringify({ version: 1, pr_number: '1', head_sha: sha, review_mode: 'approve' })).ok,
      false,
    )
    assert.equal(validateReviewArtifact('{"version":1}', { maxBytes: 4 }).ok, false)
  })
})
