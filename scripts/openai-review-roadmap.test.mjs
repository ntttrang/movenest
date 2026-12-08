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
import { filterFindings } from './lib/openai-review/self-check.mjs'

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
