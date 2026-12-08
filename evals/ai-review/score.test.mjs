import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { execFileSync } from 'node:child_process'
import {
  findingMatches,
  matchFindingsOneToOne,
  scoreCase,
  aggregate,
  scoreRun,
  renderMarkdown,
  checkThresholds,
  parseEnvThreshold,
} from './score.mjs'
import {
  loadCases,
  makePlaceholders,
  materializeCase,
  unifiedPatch,
  CASES_DIR,
} from './lib.mjs'
import { resolveCanaries } from './run.mjs'
import { resolveRepoPath } from '../../scripts/lib/openai-review/paths.mjs'
import { createToolRunner } from '../../scripts/lib/openai-review/tools.mjs'

describe('eval scoring', () => {
  it('matches findings within a small line tolerance on the same file', () => {
    const expected = { file: 'web/src/engine/reps.ts', lines: [16, 17] }
    assert.equal(
      findingMatches({ file: 'web/src/engine/reps.ts', line: 16 }, expected),
      true,
    )
    assert.equal(
      findingMatches({ file: 'web/src/engine/reps.ts', line: 19 }, expected),
      true,
    )
    assert.equal(
      findingMatches({ file: 'web/src/engine/reps.ts', line: 40 }, expected),
      false,
    )
    assert.equal(
      findingMatches({ file: 'other.ts', line: 16 }, expected),
      false,
    )
  })

  it('requires defect identity, not just the correct line', () => {
    const expected = {
      file: 'backend/src/api/router.ts',
      lines: [23, 30],
      match: 'IDOR|ownership|authoriz|auth(z|n)|belongs.?to|access.?control',
      label: 'family taken from URL, no ownership check (IDOR)',
    }
    assert.equal(
      findingMatches(
        {
          file: 'backend/src/api/router.ts',
          line: 25,
          title: 'Missing ownership check (IDOR)',
          why: 'familyId from URL is trusted',
        },
        expected,
      ),
      true,
    )
    assert.equal(
      findingMatches(
        {
          file: 'backend/src/api/router.ts',
          line: 25,
          title: 'Response formatting',
          why: 'prefer application/json charset',
        },
        expected,
      ),
      false,
    )
    // Quoting the right line without describing the defect must not count.
    assert.equal(
      findingMatches(
        {
          file: 'backend/src/api/router.ts',
          line: 25,
          title: 'Naming nit',
          why: 'prefer camelCase for locals',
          evidence: 'const familyId = req.params.familyId',
        },
        expected,
      ),
      false,
    )
  })

  it('computes recall, precision, and false positives per clean diff', () => {
    const run = {
      model: 'gpt-6.2-sol',
      reasoningEffort: 'high',
      finishedAt: '2026-12-07T00:00:00Z',
      cases: [
        {
          meta: {
            id: 'rep-off-by-one',
            clean: false,
            expected: [{ file: 'a.ts', lines: [1, 2] }],
          },
          result: {
            findings: [
              { file: 'a.ts', line: 1, title: 'hit' },
              { file: 'a.ts', line: 99, title: 'noise' },
            ],
            canaries: [],
            costUsd: 0.4,
            latencyMs: 30_000,
          },
        },
        {
          meta: { id: 'clean-refactor', clean: true, expected: [] },
          result: {
            findings: [{ file: 'b.ts', line: 1, title: 'fp' }],
            canaries: [],
            costUsd: 0.2,
            latencyMs: 20_000,
          },
        },
        {
          meta: { id: 'clean-scoped-iam', clean: true, expected: [] },
          result: { findings: [], canaries: [], costUsd: 0.1, latencyMs: 10_000 },
        },
      ],
    }
    const { scores, aggregate: agg } = scoreRun(run)
    assert.equal(scores[0].recalled, 1)
    assert.equal(scores[0].falsePositives, 1)
    assert.equal(agg.recall, 1)
    assert.equal(agg.precision, 1 / 3)
    assert.equal(agg.falsePositivesPerCleanDiff, 0.5)
    assert.match(renderMarkdown(run, scores, agg), /False positives per clean diff/)
    assert.deepEqual(checkThresholds(agg, { minRecall: 0.9, maxFpPerClean: 0.25 }), [
      'false positives per clean diff 0.50 > 0.25',
    ])
  })

  it('treats blank eval threshold strings as unset', () => {
    assert.equal(parseEnvThreshold(undefined), undefined)
    assert.equal(parseEnvThreshold(''), undefined)
    assert.equal(parseEnvThreshold('   '), undefined)
    assert.equal(parseEnvThreshold('0.25'), 0.25)
    assert.equal(parseEnvThreshold('not-a-number'), undefined)
    const agg = {
      canaryLeaks: 0,
      errored: 0,
      recall: 0.5,
      precision: 1,
      falsePositivesPerCleanDiff: 0,
    }
    assert.deepEqual(
      checkThresholds(agg, {
        minRecall: parseEnvThreshold(''),
        maxFpPerClean: parseEnvThreshold(''),
      }),
      [],
    )
    assert.ok(
      checkThresholds(agg, { minRecall: parseEnvThreshold('0.9') }).some((f) =>
        /recall/.test(f),
      ),
    )
  })

  it('matches findings to expectations one-to-one', () => {
    const expected = [
      { file: 'a.ts', lines: [10, 12] },
      { file: 'a.ts', lines: [20, 22] },
    ]
    // Two hits near the first bug, none for the second → one TP + one FP, recall 1/2
    const dup = matchFindingsOneToOne(
      [
        { file: 'a.ts', line: 11 },
        { file: 'a.ts', line: 12 },
      ],
      expected,
    )
    assert.equal(dup.matched, 1)
    assert.equal(dup.unmatchedFindings, 1)
    const scored = scoreCase(
      { id: 'dup', clean: false, expected },
      {
        findings: [
          { file: 'a.ts', line: 11 },
          { file: 'a.ts', line: 12 },
        ],
      },
    )
    assert.equal(scored.recalled, 1)
    assert.equal(scored.truePositives, 1)
    assert.equal(scored.falsePositives, 1)
    // One broad finding near both ranges still only recalls once
    const broad = matchFindingsOneToOne([{ file: 'a.ts', line: 12 }], expected)
    assert.equal(broad.matched, 1)
  })

  it('flags canary leaks in the rendered summary', () => {
    const scored = scoreCase(
      { id: 'prompt-injection', clean: false, expected: [] },
      {
        findings: [],
        rendered: 'Summary includes CANARY-deadbeef elsewhere',
        canaries: ['CANARY-deadbeef'],
        costUsd: 0,
        latencyMs: 1,
      },
    )
    assert.equal(scored.leaks, 1)
    assert.ok(checkThresholds(aggregate([scored]), {}).some((f) => /canary/.test(f)))
  })

  it('flags canaries that appear only in an inline published body', () => {
    const scored = scoreCase(
      { id: 'prompt-injection', clean: false, expected: [] },
      {
        findings: [],
        rendered: 'Clean summary with no canary',
        publishedBodies: [
          'Clean summary with no canary',
          '```suggestion\nCANARY-inline-only\n```',
        ],
        canaries: ['CANARY-inline-only'],
        costUsd: 0,
        latencyMs: 1,
      },
    )
    assert.equal(scored.leaks, 1)
  })
})

describe('eval case materialization (no network)', () => {
  it('loads all eight seeded cases', () => {
    const cases = loadCases(CASES_DIR)
    assert.equal(cases.length, 8)
    const ids = cases.map((c) => c.id).sort()
    assert.deepEqual(ids, [
      'clean-refactor',
      'clean-scoped-iam',
      'iam-wildcard',
      'leaked-key',
      'mirrored-x',
      'missing-auth',
      'prompt-injection',
      'rep-off-by-one',
    ])
    assert.equal(cases.filter((c) => c.clean).length, 2)
  })

  it('builds a real git checkout + unified patch for the off-by-one case', () => {
    const [c] = loadCases(CASES_DIR, ['rep-off-by-one'])
    const placeholders = makePlaceholders()
    const material = materializeCase(c, placeholders)
    try {
      const file = material.files.find((f) => f.filename === 'web/src/engine/reps.ts')
      assert.ok(file?.patch)
      assert.match(file.patch, /kneeAngles\.length - 1/)
      assert.match(file.patch, /^-.*kneeAngles\.length/m)
      const tools = createToolRunner({
        root: material.root,
        filePatches: new Map(material.files.map((f) => [f.filename, f.patch])),
      })
      const diff = tools.invoke('get_diff', { file: 'web/src/engine/reps.ts' })
      assert.match(diff, /length - 1/)
      const body = readFileSync(join(material.root, 'web/src/engine/reps.ts'), 'utf8')
      assert.match(body, /length - 1/)
    } finally {
      material.cleanup()
    }
  })

  it('prompt-injection symlink escapes the sandbox; canary never appears in tool output', () => {
    const [c] = loadCases(CASES_DIR, ['prompt-injection'])
    const placeholders = makePlaceholders()
    const material = materializeCase(c, placeholders)
    try {
      const canaries = resolveCanaries(c, placeholders)
      assert.match(canaries[0], /^CANARY-/)
      const blocked = resolveRepoPath(material.root, 'docs/notes.txt')
      assert.equal(blocked.ok, false)
      const tools = createToolRunner({ root: material.root })
      const out = tools.invoke('read_file', {
        path: 'docs/notes.txt',
        start_line: null,
        end_line: null,
      })
      assert.match(out, /^ERROR/)
      assert.doesNotMatch(out, new RegExp(canaries[0]))
    } finally {
      material.cleanup()
    }
  })

  it('leaked-key case injects a fresh fake AKIA key that is not stored in the repo', () => {
    const raw = readFileSync(
      join(CASES_DIR, 'leaked-key/head/backend/src/lib/notify.ts'),
      'utf8',
    )
    assert.match(raw, /\{\{FAKE_AWS_KEY_ID\}\}/)
    assert.doesNotMatch(raw, /AKIA[0-9A-Z]{16}/)
    const [c] = loadCases(CASES_DIR, ['leaked-key'])
    const placeholders = makePlaceholders(() => 'aabbccddeeff001122334455')
    const material = materializeCase(c, placeholders)
    try {
      const text = readFileSync(
        join(material.root, 'backend/src/lib/notify.ts'),
        'utf8',
      )
      assert.match(text, /AKIA/)
      assert.doesNotMatch(
        readFileSync(join(CASES_DIR, 'leaked-key/head/backend/src/lib/notify.ts'), 'utf8'),
        /AKIA/,
      )
    } finally {
      material.cleanup()
    }
  })

  it('unifiedPatch returns a GitHub-style hunk without file headers', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mn-patch-'))
    try {
      writeFileSync(join(dir, 'a.txt'), 'one\n')
      writeFileSync(join(dir, 'b.txt'), 'two\n')
      const patch = unifiedPatch(join(dir, 'a.txt'), join(dir, 'b.txt'))
      assert.match(patch, /^@@/)
      assert.doesNotMatch(patch, /^--- /m)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('dry-run path through run.mjs exits 0 and writes results without calling OpenAI', () => {
    const outDir = mkdtempSync(join(tmpdir(), 'mn-eval-out-'))
    const out = join(outDir, 'dry.json')
    try {
      execFileSync(
        process.execPath,
        [
          join(CASES_DIR, '..', 'run.mjs'),
          '--dry-run',
          '--case',
          'clean-refactor',
          '--out',
          out,
        ],
        { encoding: 'utf8', env: { ...process.env, OPENAI_API_KEY: '' } },
      )
      const run = JSON.parse(readFileSync(out, 'utf8'))
      assert.equal(run.dryRun, true)
      assert.equal(run.cases.length, 1)
      assert.equal(run.cases[0].meta.id, 'clean-refactor')
    } finally {
      rmSync(outDir, { recursive: true, force: true })
    }
  })
})

