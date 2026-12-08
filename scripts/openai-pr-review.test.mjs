import { describe, it, before, after } from 'node:test'
import assert from 'node:assert/strict'
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  symlinkSync,
  rmSync,
} from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import {
  resolveRepoPath,
  redactSecrets,
  sanitizeProse,
  fenceFor,
} from './lib/openai-review/paths.mjs'
import {
  createToolRunner,
  DEFAULT_TOOL_CAPS,
} from './lib/openai-review/tools.mjs'
import {
  runAgentLoop,
  confidenceMeetsThreshold,
} from './lib/openai-review/agent.mjs'
import { filterFindings } from './lib/openai-review/self-check.mjs'
import { createOpenAIClient } from './lib/openai-review/client.mjs'
import {
  shouldExcludePath,
  buildDiffMap,
  wrapUntrusted,
  truncatePrBody,
} from './openai-pr-review.mjs'
import {
  mapPatchRightLines,
  buildFileLineMaps,
  anchorFinding,
  findingFingerprint,
  partitionFindingsForPublish,
  extractFingerprintsFromText,
} from './lib/openai-review/diff-map.mjs'
import {
  renderInlineComment,
  renderSummaryComment,
  renderFailureComment,
  previousHeadFromComment,
} from './lib/openai-review/render.mjs'

describe('path sandbox', () => {
  /** @type {string} */
  let root
  before(() => {
    root = mkdtempSync(join(tmpdir(), 'mn-review-'))
    mkdirSync(join(root, 'src'))
    mkdirSync(join(root, 'docs'))
    mkdirSync(join(root, 'node_modules', 'x'), { recursive: true })
    mkdirSync(join(root, '.git'), { recursive: true })
    writeFileSync(join(root, 'src', 'ok.ts'), ' const x = 1\n')
    writeFileSync(join(root, '.env'), 'SECRET=1\n')
    writeFileSync(join(root, 'docs', 'ROADMAP-PARITY.md'), '### Decisions\n| 1 | yes |\n### Original questions\n')
  })
  after(() => {
    rmSync(root, { recursive: true, force: true })
  })

  it('allows in-repo relative paths', () => {
    const r = resolveRepoPath(root, 'src/ok.ts')
    assert.equal(r.ok, true)
    assert.equal(r.rel, 'src/ok.ts')
  })

  it('rejects path escape with ..', () => {
    const r = resolveRepoPath(root, '../outside')
    assert.equal(r.ok, false)
    assert.match(r.error, /escapes/)
  })

  it('rejects .git and node_modules', () => {
    assert.equal(resolveRepoPath(root, '.git/config').ok, false)
    assert.equal(resolveRepoPath(root, 'node_modules/x/index.js').ok, false)
  })

  it('rejects .env and secret material, but allows secrets.ts source', () => {
    assert.equal(resolveRepoPath(root, '.env').ok, false)
    assert.equal(resolveRepoPath(root, 'secret-values.json').ok, false)
    assert.equal(resolveRepoPath(root, 'credentials.json').ok, false)
    writeFileSync(join(root, 'secrets.ts'), 'export const x = 1\n')
    assert.equal(resolveRepoPath(root, 'secrets.ts').ok, true)
  })

  it('rejects symlink escapes outside the repo', () => {
    const outside = join(root, '..', `outside-${Date.now()}.txt`)
    writeFileSync(outside, 'OPENAI_API_KEY=sk-leaked-secret-value\n')
    try {
      symlinkSync(outside, join(root, 'docs', 'notes.txt'))
      const r = resolveRepoPath(root, 'docs/notes.txt')
      assert.equal(r.ok, false)
      assert.match(r.error, /outside|blocked/i)
    } finally {
      rmSync(outside, { force: true })
    }
  })

  it('redacts API key patterns', () => {
    const out = redactSecrets('key sk-abcdefghijklmnop and ghs_ABCDEFGHIJKLMN', {
      openaiKey: 'sk-abcdefghijklmnop',
    })
    assert.doesNotMatch(out, /sk-abcdefghijklmnop/)
    assert.match(out, /REDACTED/)
  })

  it('sanitizeProse strips images, mentions, and HTML comments', () => {
    const out = sanitizeProse(
      'Hi @owner see ![x](https://evil.example/p) <!-- openai-finding:ofp_deadbeef --> and [a](https://evil.example)',
    )
    assert.doesNotMatch(out, /evil\.example/)
    assert.doesNotMatch(out, /openai-finding/)
    assert.match(out, /@\u200bowner|@​owner/)
  })

  it('fenceFor grows past embedded backticks', () => {
    assert.equal(fenceFor('```'), '````')
  })
})

describe('tool caps', () => {
  /** @type {string} */
  let root
  before(() => {
    root = mkdtempSync(join(tmpdir(), 'mn-tools-'))
    mkdirSync(join(root, 'pkg'), { recursive: true })
    const big = Array.from({ length: 400 }, (_, i) => `line-${i} findme`).join('\n')
    writeFileSync(join(root, 'pkg', 'big.txt'), big)
    mkdirSync(join(root, 'docs'), { recursive: true })
    writeFileSync(
      join(root, 'docs', 'ROADMAP-PARITY.md'),
      '### Decisions (2026-12-07)\n| 1 | Approve |\n### Original questions\nQ',
    )
  })
  after(() => {
    rmSync(root, { recursive: true, force: true })
  })

  it('truncates read_file to maxReadChars', () => {
    const tools = createToolRunner({
      root,
      caps: { maxReadChars: 80 },
    })
    const out = tools.handlers.read_file({ path: 'pkg/big.txt' })
    assert.ok(out.length <= 80 + 80) // truncated notice may add a bit
    assert.match(out, /truncated/)
  })

  it('grep via git grep returns quickly and respects path sandbox', () => {
    execFileSync('git', ['init'], { cwd: root })
    execFileSync('git', ['add', '-A'], { cwd: root })
    execFileSync(
      'git',
      ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-m', 'files'],
      { cwd: root },
    )
    const tools = createToolRunner({
      root,
      caps: { maxGrepMatches: 5, maxGrepLineChars: 100 },
    })
    const started = Date.now()
    const out = tools.handlers.grep({
      pattern: 'findme',
      path_glob: 'pkg',
      fixed_string: true,
    })
    assert.ok(Date.now() - started < 6000)
    assert.match(out, /findme|no matches|ERROR/)
  })

  it('pathological grep pattern times out or fails safely', () => {
    const tools = createToolRunner({ root })
    const started = Date.now()
    const out = tools.handlers.grep({
      pattern: '(a+)+$',
      path_glob: '.',
      fixed_string: false,
    })
    assert.ok(Date.now() - started < 6000)
    assert.match(out, /no matches|ERROR|timed out|failed/i)
  })

  it('get_diff returns only the requested file patch', () => {
    const tools = createToolRunner({
      root,
      filePatches: {
        'pkg/big.txt': '@@\n+hello\n',
        'other.ts': '@@\n+nope\n',
      },
    })
    const out = tools.handlers.get_diff({ file: 'pkg/big.txt' })
    assert.match(out, /\+hello/)
    assert.doesNotMatch(out, /\+nope/)
  })

  it('read_doc can load decisions', () => {
    const tools = createToolRunner({ root })
    const out = tools.handlers.read_doc({ section: 'decisions' })
    assert.match(out, /Approve/)
  })

  it('exports DEFAULT_TOOL_CAPS', () => {
    assert.ok(DEFAULT_TOOL_CAPS.maxReadChars > 0)
  })
})

describe('diff exclusions', () => {
  it('excludes lockfiles and images', () => {
    assert.equal(shouldExcludePath('package-lock.json'), true)
    assert.equal(shouldExcludePath('web/src/x.png'), true)
    assert.equal(shouldExcludePath('web/src/ok.ts'), false)
  })

  it('buildDiffMap skips excluded paths', () => {
    const { patches, skipped } = buildDiffMap(
      [
        { filename: 'package-lock.json', status: 'modified', additions: 1, deletions: 0, patch: '+a' },
        { filename: 'src/a.ts', status: 'modified', additions: 1, deletions: 0, patch: '+b' },
      ],
      10_000,
    )
    assert.equal(patches.has('src/a.ts'), true)
    assert.ok(skipped.some((s) => s.includes('package-lock')))
  })
})

describe('untrusted fences', () => {
  it('wrapUntrusted strips the nonce from content and truncates PR body', () => {
    const tag = 'nonce-abc'
    const out = wrapUntrusted('pr', `hello ${tag} world`, tag)
    assert.match(out, /<untrusted id="nonce-abc"/)
    assert.doesNotMatch(out, /hello nonce-abc world/)
    assert.match(out, /\[stripped\]/)
    const long = 'x'.repeat(5000)
    assert.match(truncatePrBody(long, 100), /truncated/)
    assert.ok(truncatePrBody(long, 100).length < 200)
  })
})

describe('OpenAI client retries', () => {
  it('retries 429 then succeeds; only retries incomplete for max_output_tokens', async () => {
    let calls = 0
    const sleeps = []
    const client = createOpenAIClient({
      apiKey: 'sk-test',
      sleepImpl: async (ms) => {
        sleeps.push(ms)
      },
      now: () => 1_000_000,
      fetchImpl: async () => {
        calls += 1
        if (calls === 1) {
          return {
            ok: false,
            status: 429,
            headers: { get: () => '1' },
            text: async () => JSON.stringify({ error: 'rate' }),
          }
        }
        return {
          ok: true,
          status: 200,
          headers: { get: () => null },
          text: async () =>
            JSON.stringify({
              id: 'resp_ok',
              status: 'completed',
              output_text: 'ok',
              output: [],
            }),
        }
      },
    })
    const data = await client.createResponse({ model: 'm', input: 'x' })
    assert.equal(data.id, 'resp_ok')
    assert.equal(calls, 2)
    assert.ok(sleeps.length >= 1)

    let incompleteCalls = 0
    const strict = createOpenAIClient({
      apiKey: 'sk-test',
      sleepImpl: async () => {},
      now: () => 1_000_000,
      fetchImpl: async (_url, init) => {
        incompleteCalls += 1
        const body = JSON.parse(init.body)
        if (incompleteCalls === 1) {
          return {
            ok: true,
            status: 200,
            headers: { get: () => null },
            text: async () =>
              JSON.stringify({
                id: 'resp_bad',
                status: 'incomplete',
                incomplete_details: { reason: 'content_filter' },
                output: [],
              }),
          }
        }
        return {
          ok: true,
          status: 200,
          headers: { get: () => null },
          text: async () =>
            JSON.stringify({
              id: 'resp_retry',
              status: 'completed',
              output_text: `tokens=${body.max_output_tokens}`,
              output: [],
            }),
        }
      },
    })
    await assert.rejects(
      () => strict.createResponse({ model: 'm', input: 'x', max_output_tokens: 100 }),
      /content_filter/,
    )
    assert.equal(incompleteCalls, 1)

    let tokenCalls = 0
    const tokenClient = createOpenAIClient({
      apiKey: 'sk-test',
      sleepImpl: async () => {},
      now: () => 1_000_000,
      fetchImpl: async (_url, init) => {
        tokenCalls += 1
        const body = JSON.parse(init.body)
        if (tokenCalls === 1) {
          return {
            ok: true,
            status: 200,
            headers: { get: () => null },
            text: async () =>
              JSON.stringify({
                id: 'resp_tok',
                status: 'incomplete',
                incomplete_details: { reason: 'max_output_tokens' },
                usage: {
                  input_tokens: 100,
                  output_tokens: 50,
                  total_tokens: 150,
                  input_tokens_details: { cached_tokens: 20 },
                },
                output: [],
              }),
          }
        }
        assert.ok(body.max_output_tokens > 100)
        return {
          ok: true,
          status: 200,
          headers: { get: () => null },
          text: async () =>
            JSON.stringify({
              id: 'resp_tok2',
              status: 'completed',
              output_text: 'done',
              usage: {
                input_tokens: 200,
                output_tokens: 80,
                total_tokens: 280,
                input_tokens_details: { cached_tokens: 40 },
              },
              output: [],
            }),
        }
      },
    })
    const ok = await tokenClient.createResponse({
      model: 'm',
      input: 'x',
      max_output_tokens: 100,
    })
    assert.equal(ok.id, 'resp_tok2')
    assert.equal(tokenCalls, 2)
    assert.equal(ok.usage.input_tokens, 300)
    assert.equal(ok.usage.output_tokens, 130)
    assert.equal(ok.usage.input_tokens_details.cached_tokens, 60)
  })

  it('keeps cache-write tokens in accumulated usage', async () => {
    const client = createOpenAIClient({
      apiKey: 'sk-test',
      fetchImpl: async () => ({
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            status: 'completed',
            usage: {
              input_tokens: 100,
              output_tokens: 10,
              input_tokens_details: { cached_tokens: 40, cache_write_tokens: 25 },
            },
            output: [],
          }),
      }),
    })
    const res = await client.createResponse({ model: 'm', input: 'x' })
    assert.equal(res.usage.cache_write_tokens, 25)
    assert.equal(res.usage.input_tokens_details.cache_write_tokens, 25)
    assert.equal(res.usage.input_tokens_details.cached_tokens, 40)
  })

  it('renderFailureComment includes marker and sanitized error', () => {
    const body = renderFailureComment({
      model: 'gpt-test',
      headSha: 'abc1234',
      error: 'HTTP 429 ![x](https://evil.example)',
    })
    assert.match(body, /openai-ai-review-failed/)
    assert.match(body, /failed before publishing/i)
    assert.doesNotMatch(body, /evil\.example/)
    assert.equal(previousHeadFromComment({ user: { login: 'github-actions[bot]' }, body }), '')
    const success = '<!-- openai-ai-review -->\n<!-- openai-ai-review head=abc1234dead -->\n'
    assert.equal(
      previousHeadFromComment({ user: { login: 'github-actions[bot]' }, body: success }),
      'abc1234dead',
    )
    assert.equal(previousHeadFromComment({ user: { login: 'someone' }, body: success }), '')
  })
})

describe('confidence filter', () => {
  it('confidenceMeetsThreshold', () => {
    assert.equal(confidenceMeetsThreshold('high', 'medium'), true)
    assert.equal(confidenceMeetsThreshold('medium', 'medium'), true)
    assert.equal(confidenceMeetsThreshold('low', 'medium'), false)
  })

  it('filterFindings drops low confidence and duplicates by file+category', () => {
    const { kept, dropped } = filterFindings(
      [
        {
          severity: 'high',
          confidence: 'low',
          verdict: 'confirmed',
          file: 'a.ts',
          line: 1,
          title: 'x',
          category: 'auth',
          evidence: 'const x = 1',
        },
        {
          severity: 'medium',
          confidence: 'medium',
          verdict: 'confirmed',
          file: 'a.ts',
          line: 2,
          title: 'y phrasing A',
          category: 'null-deref',
          evidence: 'foo()',
        },
        {
          severity: 'medium',
          confidence: 'high',
          verdict: 'confirmed',
          file: 'a.ts',
          line: 9,
          title: 'y phrasing B',
          category: 'null-deref',
          evidence: 'foo()',
        },
        {
          severity: 'low',
          confidence: 'high',
          verdict: 'refuted',
          refutation_reason: 'already guarded',
          file: 'a.ts',
          line: 3,
          title: 'z',
          category: 'style',
          evidence: 'bar()',
        },
      ],
      'medium',
    )
    assert.equal(kept.length, 1)
    assert.equal(kept[0].category, 'null-deref')
    assert.ok(dropped.length >= 2)
  })
})

describe('agent loop with mocked OpenAI client', () => {
  /** @type {string} */
  let root
  before(() => {
    root = mkdtempSync(join(tmpdir(), 'mn-agent-'))
    mkdirSync(join(root, 'src'), { recursive: true })
    writeFileSync(join(root, 'src', 'bug.ts'), 'export const leak = process.env.SECRET\n')
  })
  after(() => {
    rmSync(root, { recursive: true, force: true })
  })

  it('invokes tools then returns draft text (stateless store:false history)', async () => {
    let calls = 0
    const client = {
      async createResponse(body) {
        calls += 1
        assert.equal(body.store, false)
        assert.equal(body.previous_response_id, undefined)
        assert.ok(Array.isArray(body.input))
        if (calls === 1) {
          return {
            id: 'resp_1',
            status: 'completed',
            usage: { total_tokens: 100, input_tokens: 80, output_tokens: 20 },
            output: [
              {
                type: 'function_call',
                name: 'read_file',
                call_id: 'call_1',
                arguments: JSON.stringify({
                  path: 'src/bug.ts',
                  start_line: null,
                  end_line: null,
                }),
              },
            ],
          }
        }
        // Step 2 must include prior function_call + function_call_output in history
        const types = body.input.map((i) => i.type || i.role)
        assert.ok(types.includes('function_call'))
        assert.ok(types.includes('function_call_output'))
        return {
          id: 'resp_2',
          status: 'completed',
          usage: { total_tokens: 50, input_tokens: 40, output_tokens: 10 },
          output: [
            {
              type: 'message',
              role: 'assistant',
              content: [
                {
                  type: 'output_text',
                  text: '## Summary\nFound a leak.\n\n## Draft findings\n### 1. [high] `src/bug.ts:1` — env leak\n- evidence from read_file\n- confidence: high',
                },
              ],
            },
          ],
          output_text:
            '## Summary\nFound a leak.\n\n## Draft findings\n### 1. [high] `src/bug.ts:1` — env leak\n- evidence from read_file\n- confidence: high',
        }
      },
    }

    const tools = createToolRunner({ root, filePatches: new Map() })
    const result = await runAgentLoop({
      client,
      tools,
      model: 'gpt-test',
      input: 'review please',
      maxSteps: 4,
      maxWallMs: 10_000,
      maxTotalTokens: 10_000,
      reasoningEffort: 'medium',
    })

    assert.ok(result.toolCalls >= 1)
    assert.ok(result.stepsUsed >= 2)
    assert.match(result.draftText, /env leak|Found a leak/)
    assert.ok(tools.evidence.some((e) => e.tool === 'read_file'))
  })

  it('wrap-up includes pending tool outputs and rejects unanswered calls', async () => {
    let calls = 0
    const client = {
      async createResponse(body) {
        calls += 1
        assert.equal(body.store, false)
        assert.equal(body.previous_response_id, undefined)
        const pending = (body.input || []).filter((i) => i.type === 'function_call')
        for (const call of pending) {
          const answered = (body.input || []).some(
            (i) =>
              i.type === 'function_call_output' && i.call_id === call.call_id,
          )
          if (!answered) {
            throw new Error(`No tool output found for function call ${call.call_id}`)
          }
        }
        if (calls === 1) {
          return {
            id: 'resp_1',
            status: 'completed',
            usage: { total_tokens: 10 },
            output: [
              {
                type: 'function_call',
                name: 'list_dir',
                call_id: 'call_wrap',
                arguments: JSON.stringify({ path: 'src' }),
              },
            ],
          }
        }
        // Wrap-up (tool_choice none) after max_steps=1
        assert.equal(body.tool_choice, 'none')
        return {
          id: 'resp_wrap',
          status: 'completed',
          usage: { total_tokens: 10 },
          output_text: '## Summary\nwrap ok\n## Draft findings\n(none)',
          output: [
            {
              type: 'message',
              content: [{ type: 'output_text', text: '## Summary\nwrap ok\n## Draft findings\n(none)' }],
            },
          ],
        }
      },
    }
    const tools = createToolRunner({ root })
    const result = await runAgentLoop({
      client,
      tools,
      model: 'gpt-test',
      input: 'x',
      maxSteps: 1,
      maxWallMs: 60_000,
      maxTotalTokens: 100_000,
    })
    assert.equal(result.stoppedReason, 'max_steps')
    assert.match(result.draftText, /wrap ok/)
    assert.ok(result.toolCalls >= 1)
  })

  it('maps unified diff RIGHT lines and falls back outside the hunk', () => {
    const patch = [
      '@@ -10,4 +10,5 @@',
      ' context',
      '-old',
      '+newA',
      '+newB',
      ' trail',
    ].join('\n')
    const { lines } = mapPatchRightLines(patch)
    assert.equal(lines.has(10), true)
    assert.equal(lines.has(11), true)
    assert.equal(lines.has(12), true)
    assert.equal(lines.has(13), true)

    // +++i must count as an added line (GitHub files[].patch has no +++ headers)
    const plusPlus = [
      '@@ -1,2 +1,4 @@',
      ' let i = 0',
      '+++i',
      '+bug()',
      ' end',
    ].join('\n')
    const mapped = mapPatchRightLines(plusPlus)
    assert.deepEqual([...mapped.lines].sort((a, b) => a - b), [1, 2, 3, 4])

    const maps = buildFileLineMaps([{ filename: 'src/a.ts', patch }])
    assert.equal(anchorFinding({ file: 'src/a.ts', line: 11 }, maps).ok, true)
    assert.equal(anchorFinding({ file: 'src/a.ts', line: 99 }, maps).ok, false)
    assert.equal(anchorFinding({ file: 'missing.ts', line: 1 }, maps).ok, false)

    const finding = {
      severity: 'high',
      confidence: 'high',
      file: 'src/a.ts',
      line: 11,
      title: 'bad',
      category: 'null-deref',
    }
    const fp = findingFingerprint(finding, maps)
    const already = new Set([fp])
    const part = partitionFindingsForPublish(
      [
        finding,
        { ...finding, line: 99, title: 'outside', category: 'docs' },
        { ...finding, title: 'again', category: 'other' },
      ],
      maps,
      already,
    )
    assert.equal(part.skippedDupes.length, 1)
    assert.equal(part.inline.length, 1)
    assert.equal(part.outside.length, 1)
    assert.match(part.outside[0].reason, /not in diff|line not/i)

    const part2 = partitionFindingsForPublish([finding], maps, new Set())
    assert.equal(part2.inline.length, 1)
    assert.equal(part2.inline[0].anchor.side, 'RIGHT')

    const inlineBody = renderInlineComment({
      finding: { ...finding, why: 'because', suggestion: 'fixed()' },
      fingerprint: fp,
    })
    assert.match(inlineBody, /suggestion/)
    assert.ok(extractFingerprintsFromText(inlineBody).has(fp))

    const indented = renderInlineComment({
      finding: {
        ...finding,
        why: 'indent',
        suggestion: '  key: value\n  other: 1',
      },
      fingerprint: fp,
    })
    assert.match(indented, /```suggestion\n  key: value\n  other: 1\n```/)
    const redactedFallback = renderInlineComment({
      finding: {
        ...finding,
        why: 'secret',
        suggestion: '  token: sk-abcdefghijklmnopqrstuvwxyz012345',
      },
      fingerprint: fp,
    })
    assert.doesNotMatch(redactedFallback, /```suggestion/)
    assert.match(redactedFallback, /\*\*Suggested fix:\*\*/)

    const summary = renderSummaryComment({
      model: 'gpt-test',
      headSha: 'abc1234deadbeef',
      summary: 'Looks fine ![x](https://evil.example/p)',
      walkthrough: [{ path: 'src/a.ts', description: 'tweaks' }],
      sequenceNote: 'n/a',
      planConformance: 'ok',
      findings: [finding],
      outsideFindings: part.outside,
      stepsUsed: 2,
      toolCalls: 1,
      totalTokens: 10,
      estimatedCostUsd: 0.01,
      stoppedReason: 'completed',
      inlinePosted: 1,
    })
    assert.match(summary, /Walkthrough/)
    assert.match(summary, /Outside diff range/)
    assert.match(summary, /openai-ai-review head=abc1234deadbeef/)
    assert.doesNotMatch(summary, /evil\.example/)
    assert.doesNotMatch(summary, /openai-finding:/) // outside items must not embed fingerprints
  })

  it('clears suggestion when start_line is reversed', () => {
    const simple = [
      '@@ -1,4 +1,4 @@',
      ' a',
      '-b',
      '+b2',
      '-c',
      '+c2',
      ' d',
    ].join('\n')
    const smaps = buildFileLineMaps([{ filename: 'rev.ts', patch: simple }])
    const reversed = partitionFindingsForPublish(
      [
        {
          severity: 'high',
          confidence: 'high',
          file: 'rev.ts',
          line: 2,
          start_line: 3,
          title: 'rev',
          why: 'w',
          category: 'bug',
          suggestion: 'x\ny',
        },
      ],
      smaps,
      new Set(),
    )
    assert.equal(reversed.inline.length, 1)
    assert.equal(reversed.inline[0].anchor.rangeDropped, true)
    assert.equal(reversed.inline[0].finding.suggestion, '')
  })

  it('clears suggestion when start_line range is dropped or line count mismatches', () => {
    const patch = [
      '@@ -1,3 +1,4 @@',
      ' a',
      '+b',
      '+c',
      ' d',
    ].join('\n')
    const maps = buildFileLineMaps([{ filename: 'f.ts', patch }])
    // start_line 1..3 is contiguous on RIGHT; suggestion must have 3 lines or be cleared
    const badCount = partitionFindingsForPublish(
      [
        {
          severity: 'medium',
          confidence: 'high',
          file: 'f.ts',
          line: 3,
          start_line: 1,
          title: 'range',
          category: 'logic',
          suggestion: 'only-one-line',
        },
      ],
      maps,
      new Set(),
    )
    assert.equal(badCount.inline.length, 1)
    assert.equal(badCount.inline[0].finding.suggestion, '')

    // Invalid start_line (gap) → rangeDropped clears suggestion
    const gapPatch = [
      '@@ -1,1 +1,1 @@',
      '+solo',
      '@@ -10,1 +10,1 @@',
      '+later',
    ].join('\n')
    const gapMaps = buildFileLineMaps([{ filename: 'g.ts', patch: gapPatch }])
    const dropped = partitionFindingsForPublish(
      [
        {
          severity: 'low',
          confidence: 'high',
          file: 'g.ts',
          line: 10,
          start_line: 1,
          title: 'gap',
          category: 'style',
          suggestion: 'a\nb\nc',
        },
      ],
      gapMaps,
      new Set(),
    )
    assert.equal(dropped.inline.length, 1)
    assert.equal(dropped.inline[0].anchor.rangeDropped, true)
    assert.equal(dropped.inline[0].finding.suggestion, '')
  })

  it('stops when maxSteps would be exceeded and still publishes draft', async () => {
    let calls = 0
    const client = {
      async createResponse(body) {
        calls += 1
        assert.equal(body.previous_response_id, undefined)
        const pending = (body.input || []).filter((i) => i.type === 'function_call')
        for (const call of pending) {
          const answered = (body.input || []).some(
            (i) =>
              i.type === 'function_call_output' && i.call_id === call.call_id,
          )
          if (!answered) {
            throw new Error(`No tool output found for function call ${call.call_id}`)
          }
        }
        if (calls <= 2) {
          return {
            id: `resp_${calls}`,
            status: 'completed',
            usage: { total_tokens: 10 },
            output: [
              {
                type: 'function_call',
                name: 'list_dir',
                call_id: `call_${calls}`,
                arguments: JSON.stringify({ path: 'src' }),
              },
            ],
          }
        }
        return {
          id: `resp_${calls}`,
          status: 'completed',
          usage: { total_tokens: 10 },
          output_text: '## Summary\nbudget wrap\n## Draft findings\n(none)',
          output: [
            {
              type: 'message',
              content: [
                {
                  type: 'output_text',
                  text: '## Summary\nbudget wrap\n## Draft findings\n(none)',
                },
              ],
            },
          ],
        }
      },
    }
    const tools = createToolRunner({ root })
    const result = await runAgentLoop({
      client,
      tools,
      model: 'gpt-test',
      input: 'x',
      maxSteps: 2,
      maxWallMs: 60_000,
      maxTotalTokens: 100_000,
    })
    assert.ok(result.stepsUsed >= 2)
    assert.equal(result.stoppedReason, 'max_steps')
    assert.match(result.draftText, /Summary|budget|none/i)
  })
})
