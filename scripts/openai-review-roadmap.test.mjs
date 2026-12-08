import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import {
  buildObligations,
  evaluateObligations,
  isExemptPath,
} from './lib/openai-review/obligations.mjs'
import { runAgentLoop } from './lib/openai-review/agent.mjs'
import { createToolRunner } from './lib/openai-review/tools.mjs'
import { renderHowThisReviewWasDone, renderSummaryComment } from './lib/openai-review/render.mjs'
import { filterFindings, mapSeverity } from './lib/openai-review/self-check.mjs'
import { extractCandidates, verifyCandidates } from './lib/openai-review/candidates.mjs'
import { classifyRiskTier, clampTier, tierProfile, resolveTier, dedupeCandidates } from './lib/openai-review/tiers.mjs'
import { parseSourceryComments, suppressSourceryEcho } from './lib/openai-review/sourcery.mjs'
import { classifyPriorFinding, selectIncrementalFiles, classifyBotComments } from './lib/openai-review/incremental.mjs'
import { estimateCostUsd } from './lib/openai-review/pricing.mjs'
import { diffIamStatements } from './lib/openai-review/iam-diff.mjs'
import { buildReferenceIndex } from './openai-review-evidence.mjs'

function msg(text) {
  return {
    type: 'message',
    role: 'assistant',
    content: [{ type: 'output_text', text }],
  }
}

describe('confirmed but ungrounded', () => {
  it('keeps a verifier-confirmed quote miss visible instead of dropping it silently', () => {
    const root = mkdtempSync(join(tmpdir(), 'mn-unground-'))
    try {
      mkdirSync(join(root, 'src'))
      writeFileSync(join(root, 'src/a.ts'), 'export const real = 1\n')
      const { kept, confirmedUngrounded } = filterFindings(
        [
          {
            severity: 'high',
            confidence: 'high',
            verdict: 'confirmed',
            file: 'src/a.ts',
            line: 1,
            title: 'invented crash',
            category: 'crash',
            evidence: 'this quote is not in the file',
          },
        ],
        'medium',
        { root, changedFiles: ['src/a.ts'] },
      )
      assert.equal(kept.length, 0)
      assert.equal(confirmedUngrounded.length, 1)
      assert.match(confirmedUngrounded[0].dropReason, /not found/)
      const html = renderSummaryComment({
        model: 'gpt-6.2-sol',
        headSha: 'abc',
        summary: 's',
        findings: [],
        confirmedUngrounded,
        droppedFindings: confirmedUngrounded,
      })
      assert.match(html, /Confirmed but ungrounded/)
      assert.match(html, /invented crash/)
      assert.doesNotMatch(html, /draft finding\(s\) dropped by self-check/)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})

describe('per-finding verification', () => {
  it('maps severity from the category and keeps a failed criterion out of the inline set', () => {
    assert.equal(mapSeverity('secret-exposure', 'low'), 'critical')
    assert.equal(mapSeverity('iam-wildcard', 'low'), 'high')
    assert.equal(mapSeverity('naming', 'high'), 'low')
    const { kept, worthALook } = filterFindings(
      [
        {
          severity: 'low',
          confidence: 'high',
          verdict: 'confirmed',
          file: 'src/a.ts',
          line: 1,
          title: 'style only',
          category: 'naming',
          evidence: 'const n = 1',
          criterion_valid: true,
          criterion_reachable: true,
          criterion_actionable: false,
          criterion_matters: true,
        },
      ],
      'medium',
      {
        root: '/tmp',
        changedFiles: ['src/a.ts'],
        patches: new Map([['src/a.ts', '@@ -1 +1 @@\n+const n = 1\n']]),
        mapSeverity: true,
        inlineMinSeverity: 'medium',
      },
    )
    assert.equal(kept.length, 0)
    assert.equal(worthALook.length, 1)
    assert.match(worthALook[0].worthReason, /criterion/)
  })

  it('verifies each candidate on its own call and sends the rest to worth-a-look', async () => {
    const calls = []
    const client = {
      async createResponse(body) {
        calls.push(body)
        return {
          output: [
            {
              type: 'message',
              content: [
                {
                  type: 'output_text',
                  text: JSON.stringify({
                    summary: 'ok',
                    findings: [
                      {
                        severity: 'high',
                        confidence: 'high',
                        verdict: 'confirmed',
                        file: 'src/a.ts',
                        line: 1,
                        title: 'real bug',
                        category: 'crash',
                        evidence: 'const n = 1',
                        why: 'breaks',
                        trigger: 'n is 0',
                        criterion_valid: true,
                        criterion_reachable: true,
                        criterion_actionable: true,
                        criterion_matters: true,
                      },
                    ],
                  }),
                },
              ],
            },
          ],
          usage: { input_tokens: 10, output_tokens: 5, input_tokens_details: { cached_tokens: 0 } },
        }
      },
    }
    const draft = [
      '### 1. [high] `src/a.ts:1` — real bug',
      '### 2. [low] `src/b.ts:2` — nit',
      '### 3. [medium] `src/c.ts:3` — extra',
    ].join('\n')
    const candidates = extractCandidates(draft)
    assert.equal(candidates.length, 3)
    const checked = await verifyCandidates({
      client,
      model: 'gpt-6.2-sol',
      candidates,
      maxCandidates: 1,
      draftText: draft,
      evidence: [],
      changedFiles: ['src/a.ts', 'src/b.ts', 'src/c.ts'],
      root: '/tmp',
      patches: new Map([['src/a.ts', '@@ -1 +1 @@\n+const n = 1\n']]),
      minConfidence: 'medium',
    })
    assert.equal(calls.length, 1)
    assert.equal(calls[0].reasoning.effort, 'high')
    assert.equal(checked.findings.length, 1)
    assert.equal(checked.worthALook.length, 2)
    const critical = await verifyCandidates({
      client,
      model: 'gpt-6.2-sol',
      candidates: extractCandidates('### 1. [critical] `src/a.ts:1` — leak'),
      maxCandidates: 1,
      evidence: [],
      changedFiles: ['src/a.ts'],
      root: '/tmp',
      patches: new Map([['src/a.ts', '@@ -1 +1 @@\n+const n = 1\n']]),
    })
    assert.equal(critical && calls.at(-1).reasoning.effort, 'xhigh')
  })
})

describe('risk tiers', () => {
  it('keeps deep when the diff touches a risk path or the hint says deep, and light for docs or a small diff', () => {
    assert.equal(classifyRiskTier({ changedFiles: ['backend/lib/stack.ts'], lineCount: 10 }), 'deep')
    assert.equal(classifyRiskTier({ changedFiles: ['web/src/ui/a.ts'], lineCount: 10 }), 'deep')
    assert.equal(classifyRiskTier({ changedFiles: ['docs/a.md'], tierHint: 'deep' }), 'deep')
    assert.equal(classifyRiskTier({ changedFiles: ['src/a.ts'], lineCount: 400 }), 'deep')
    assert.equal(classifyRiskTier({ changedFiles: ['docs/a.md'], lineCount: 80 }), 'light')
    assert.equal(classifyRiskTier({ changedFiles: ['src/a.ts'], lineCount: 12 }), 'light')
    assert.equal(classifyRiskTier({ changedFiles: ['src/a.ts'], lineCount: 80 }), 'standard')
    assert.equal(tierProfile('light').effort, 'medium')
    assert.equal(tierProfile('light').maxSteps, 6)
    assert.equal(tierProfile('deep', { OPENAI_REVIEW_DEEP_FINDERS: '3' }).finders, 3)
    assert.equal(tierProfile('deep').finders, 2)
  })

  it('does not let a model light answer lower a deterministic deep tier', async () => {
    assert.equal(clampTier('deep', 'light'), 'deep')
    assert.equal(clampTier('light', 'deep'), 'deep')
    const client = {
      async createResponse() {
        return { output: [{ type: 'message', content: [{ type: 'output_text', text: 'light' }] }] }
      },
    }
    const tier = await resolveTier({
      client,
      modelTriage: true,
      changedFiles: ['.github/workflows/ci.yml'],
      lineCount: 20,
    })
    assert.equal(tier, 'deep')
  })

  it('counts overlapping candidates once and orders by votes', () => {
    const merged = dedupeCandidates([
      { file: 'a.ts', line: 10, severity: 'medium', title: 'one', draft: 'a' },
      { file: 'a.ts', line: 12, severity: 'high', title: 'two', draft: 'b' },
      { file: 'b.ts', line: 1, severity: 'critical', title: 'three', draft: 'c' },
    ])
    assert.equal(merged.length, 2)
    assert.equal(merged[0].votes, 2)
    assert.equal(merged[0].severity, 'high')
    assert.equal(merged[1].file, 'b.ts')
  })
})

describe('Sourcery cross-check', () => {
  it('parses root sourcery-ai comments and drops replies and other bots', () => {
    const notes = parseSourceryComments([
      {
        user: { login: 'sourcery-ai[bot]' },
        path: 'web/src/ui/mountReadyCheck.ts',
        line: 39,
        body: '**🔴 Critical · Untrusted PR code gets credentials**\nThe checkout runs the PR script.',
      },
      {
        user: { login: 'sourcery-ai[bot]' },
        path: 'web/src/ui/mountReadyCheck.ts',
        line: 40,
        in_reply_to_id: 9,
        body: 'reply',
      },
      { user: { login: 'cursor[bot]' }, path: 'a.ts', line: 1, body: 'not sourcery' },
      { path: 'web/src/main.ts', line: 353, body: '**🟠 High · Camera stays active after leaving play**' },
    ])
    assert.equal(notes.length, 2)
    assert.equal(notes[0].path, 'web/src/ui/mountReadyCheck.ts')
    assert.equal(notes[1].line, 353)
  })

  it('does not inline a confirmed overlap that adds no trigger or caller', () => {
    const notes = [{ path: 'src/a.ts', line: 10, body: 'existing note' }]
    const split = suppressSourceryEcho(
      [
        { file: 'src/a.ts', line: 12, title: 'same bug', why: 'this is wrong', evidence: 'x' },
        { file: 'src/a.ts', line: 12, title: 'with trigger', why: 'callers pass 0', trigger: 'n === 0' },
        { file: 'src/b.ts', line: 1, title: 'other', why: 'distinct' },
      ],
      notes,
    )
    assert.equal(split.inline.length, 2)
    assert.equal(split.echoed.length, 1)
    assert.match(split.echoed[0].worthReason, /Sourcery/)
    assert.equal(split.inline[0].title, 'with trigger')
  })
})

describe('checks evidence', () => {
  it('diffs IAM statements and flags a new wildcard', () => {
    const diff = diffIamStatements(
      [{ Action: 's3:GetObject', Resource: 'arn:aws:s3:::bucket/*' }],
      [
        { Action: 's3:GetObject', Resource: 'arn:aws:s3:::bucket/*' },
        { Action: '*', Resource: '*' },
      ],
    )
    assert.equal(diff.added.length, 1)
    assert.equal(diff.removed.length, 0)
    assert.equal(diff.widened.length, 1)
    const partial = diffIamStatements(
      [],
      [{ Action: 's3:*', Resource: 'arn:aws:s3:::bucket' }],
    )
    assert.equal(partial.widened.length, 1)
    const effect = diffIamStatements(
      [{ Effect: 'Deny', Action: 's3:GetObject', Resource: 'arn:aws:s3:::bucket' }],
      [{ Effect: 'Allow', Action: 's3:GetObject', Resource: 'arn:aws:s3:::bucket' }],
    )
    assert.equal(effect.added.length, 1)
    assert.equal(effect.removed.length, 1)
    assert.equal(effect.widened.length, 1)
  })

  it('builds a text reference index without executing it', () => {
    const root = mkdtempSync(join(tmpdir(), 'mn-refs-'))
    try {
      mkdirSync(join(root, 'src'))
      writeFileSync(join(root, 'src/a.ts'), 'export function totalReps() { return 1 }\n')
      writeFileSync(join(root, 'src/b.ts'), 'import { totalReps } from "./a"\ntotalReps()\n')
      const index = buildReferenceIndex(root, ['src/a.ts', 'src/b.ts'])
      assert.equal(index.method, 'text')
      assert.ok(index.symbols.totalReps.some((hit) => hit.kind === 'export' && hit.file === 'src/a.ts'))
      assert.ok(index.symbols.totalReps.some((hit) => hit.kind === 'use' && hit.file === 'src/b.ts'))
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})

describe('incremental re-review', () => {
  it('classifies a prior quote as still present or fixed and does not treat that as resolving the thread', () => {
    assert.equal(
      classifyPriorFinding({ quote: 'return n - 1', fileText: 'export function f() {\n  return n - 1\n}\n' }),
      'still_present',
    )
    assert.equal(
      classifyPriorFinding({ quote: 'return n - 1', fileText: 'export function f() {\n  return n\n}\n' }),
      'fixed',
    )
    assert.equal(classifyPriorFinding({ quote: '', fileText: 'return n' }), 'unknown')
    const comments = classifyBotComments(
      [
        {
          user: { login: 'github-actions[bot]' },
          path: 'src/a.ts',
          line: 2,
          body: '_Evidence:_ return n - 1',
        },
        { user: { login: 'cursor[bot]' }, path: 'src/a.ts', line: 2, body: '_Evidence:_ return n - 1' },
      ],
      () => 'return n - 1\n',
    )
    assert.equal(comments.length, 1)
    assert.equal(comments[0].status, 'still_present')
    const html = renderSummaryComment({
      model: 'gpt-6.2-sol',
      headSha: 'abc',
      summary: 's',
      findings: [],
      priorFindings: comments,
      incrementalNote: 'Incremental review of 1 file(s).',
    })
    assert.match(html, /still present/)
    assert.match(html, /Threads are left open/)
    assert.doesNotMatch(html, /resolved the thread/i)
  })

  it('keeps only the files that changed since the previous head', () => {
    assert.deepEqual(selectIncrementalFiles(['a.ts', 'b.ts', 'c.ts'], ['b.ts']), ['b.ts'])
  })

  it('bills gpt-6.2 cache reads at 0.05x and cache writes at 1.25x', () => {
    const full = estimateCostUsd('gpt-6.2-sol', { input_tokens: 1_000_000, output_tokens: 0 })
    const reads = estimateCostUsd('gpt-6.2-sol', {
      input_tokens: 1_000_000,
      output_tokens: 0,
      cached_tokens: 1_000_000,
    })
    const writes = estimateCostUsd('gpt-6.2-sol', {
      input_tokens: 1_000_000,
      output_tokens: 0,
      cache_write_tokens: 1_000_000,
    })
    const other = estimateCostUsd('gpt-5-mini', {
      input_tokens: 1_000_000,
      output_tokens: 0,
      cached_tokens: 1_000_000,
    })
    assert.equal(full, 2)
    assert.ok(Math.abs(reads - 0.1) < 1e-9)
    assert.ok(Math.abs(writes - 2.5) < 1e-9)
    assert.ok(Math.abs(other - 0.025) < 1e-9)
  })
})

describe('obligations ledger', () => {
  it('exempts fixture and eval-case paths and requires callers, tests, and risk checks', () => {
    assert.equal(isExemptPath('evals/ai-review/cases/rep-off-by-one/head/a.ts'), true)
    assert.equal(isExemptPath('evals/ai-review/dataset/planted/x/head/a.ts'), true)
    assert.equal(isExemptPath('web/src/engine/__fixtures__/squat-loop.ts'), true)
    const root = mkdtempSync(join(tmpdir(), 'mn-ob-'))
    try {
      mkdirSync(join(root, 'web/src/engine'), { recursive: true })
      mkdirSync(join(root, 'backend/lib'), { recursive: true })
      writeFileSync(
        join(root, 'web/src/engine/reps.ts'),
        'export function totalReps(xs: number[]) { return xs.length }\n',
      )
      writeFileSync(join(root, 'backend/lib/stack.ts'), 'export class Stack {}\n')
      const items = buildObligations({
        changedFiles: [
          'web/src/engine/reps.ts',
          'backend/lib/stack.ts',
          'evals/ai-review/cases/x/head/a.ts',
          'web/src/engine/__fixtures__/squat-loop.ts',
        ],
        root,
      })
      assert.ok(items.some((item) => item.kind === 'callers' && item.symbol === 'totalReps'))
      assert.ok(items.some((item) => item.kind === 'test' && item.file === 'web/src/engine/reps.ts'))
      assert.ok(items.some((item) => item.kind === 'risk' && item.detail.includes('off-by-one')))
      assert.ok(items.some((item) => item.kind === 'risk' && item.detail.includes('IAM')))
      assert.ok(items.every((item) => !item.file.includes('evals/')))
      assert.ok(items.every((item) => !item.file.includes('__fixtures__')))
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('clears a caller obligation only after a grep, and a test obligation after opening the test', () => {
    const obligations = [
      { id: 'c', kind: 'callers', file: 'web/src/engine/reps.ts', symbol: 'totalReps', detail: 'grep callers of totalReps' },
      { id: 't', kind: 'test', file: 'web/src/engine/reps.ts', detail: 'open the test' },
    ]
    const before = evaluateObligations(obligations, [
      { tool: 'get_diff', args: { file: 'web/src/engine/reps.ts' }, output: 'diff' },
    ])
    assert.equal(before.open, 2)
    const after = evaluateObligations(obligations, [
      { tool: 'grep', args: { pattern: 'totalReps', path_glob: 'web/src' }, output: 'web/src/ui/play.ts:1:totalReps' },
      { tool: 'read_file', args: { path: 'web/src/engine/__tests__/reps.test.ts' }, output: 'totalReps' },
    ])
    assert.equal(after.open, 0)
    const narrow = evaluateObligations(obligations, [
      { tool: 'grep', args: { pattern: 'totalReps', path_glob: 'docs/README.md' }, output: 'no matches' },
    ])
    assert.equal(narrow.open, 2)
  })

  it('does not let the model stop while obligations are open and budget remains', async () => {
    const root = mkdtempSync(join(tmpdir(), 'mn-ob-loop-'))
    try {
      mkdirSync(join(root, 'src'))
      const bodies = []
      const client = {
        async createResponse(body) {
          bodies.push(body)
          const grepped = (body.input || []).some((item) => item.type === 'function_call' && item.name === 'grep')
          if (grepped) {
            return { status: 'completed', usage: { input_tokens: 12, output_tokens: 5 }, output: [msg('## Summary\nchecked callers')], output_text: '## Summary\nchecked callers' }
          }
          const nudged = (body.input || []).some(
            (item) => item.role === 'user' && String(item.content).includes('Obligations still open'),
          )
          if (!nudged) {
            return { status: 'completed', usage: { input_tokens: 10, output_tokens: 5 }, output: [msg('## Summary\nearly')], output_text: '## Summary\nearly' }
          }
          return {
            status: 'completed',
            usage: { input_tokens: 20, output_tokens: 5 },
            output: [
              {
                type: 'function_call',
                name: 'grep',
                call_id: 'g1',
                arguments: JSON.stringify({ pattern: 'totalReps', path_glob: 'src', fixed_string: true }),
              },
            ],
          }
        },
      }
      const tools = createToolRunner({ root })
      const result = await runAgentLoop({
        client,
        tools,
        model: 'm',
        input: 'review',
        maxSteps: 4,
        maxWallMs: 60_000,
        maxTotalTokens: 50_000,
        obligations: [
          { id: 'c', kind: 'callers', file: 'src/reps.ts', symbol: 'totalReps', detail: 'grep callers of totalReps' },
        ],
      })
      assert.ok(bodies.length >= 2)
      assert.match(JSON.stringify(bodies[1].input), /Obligations still open/)
      assert.equal(result.stoppedReason, 'completed')
      assert.equal(result.obligations.open, 0)
      assert.ok(result.stepsUsed > 1)
      assert.match(result.draftText, /checked callers/)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('renders the ledger in the details block', () => {
    const html = renderHowThisReviewWasDone({
      stepsUsed: 2,
      toolCalls: 1,
      coverage: { covered: ['a.ts'], missingDetail: [], skipped: [] },
      obligations: {
        total: 1,
        open: 1,
        items: [{ done: false, detail: 'grep callers of totalReps' }],
      },
    })
    assert.match(html, /Obligations:/)
    assert.match(html, /grep callers of totalReps/)
  })
})
