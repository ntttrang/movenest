import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { execFileSync } from 'node:child_process'
import { wilsonInterval, mcnemar, clusterBootstrap, passRates } from './stats.mjs'
import { loadLabels, classifyFindings, buildJudgePrompt, LABEL_VALUES } from './labels.mjs'
import {
  loadEvalCases,
  selectCases,
  materializeAny,
  materializeReplay,
  REPO_ROOT,
} from './lib.mjs'
import { compareRuns, scoreCase, scoreRun } from './score.mjs'
import { parseArgs } from './run.mjs'
import { findingFingerprint } from '../../scripts/lib/openai-review/diff-map.mjs'

const gitEnv = {
  ...process.env,
  GIT_AUTHOR_NAME: 'eval',
  GIT_AUTHOR_EMAIL: 'eval@example.com',
  GIT_COMMITTER_NAME: 'eval',
  GIT_COMMITTER_EMAIL: 'eval@example.com',
}

function git(cwd, args) {
  return execFileSync('git', args, { cwd, env: gitEnv, encoding: 'utf8' }).trim()
}

describe('eval dataset', () => {
  const all = loadEvalCases()

  it('keeps smoke, dev, and held-out as separate splits with unique ids', () => {
    const ids = all.map((c) => c.id)
    assert.equal(new Set(ids).size, ids.length)
    const smoke = all.filter((c) => c.split === 'smoke')
    const dev = all.filter((c) => c.split === 'dev')
    const held = all.filter((c) => c.split === 'heldout')
    assert.equal(smoke.length, 8)
    assert.ok(dev.length >= 40, `dev ${dev.length}`)
    assert.ok(held.length >= 60, `heldout ${held.length}`)
    const planted = all.filter((c) => (c.tags || []).includes('planted') && c.split !== 'smoke')
    assert.equal(planted.length, 11)
    const realBugs = all
      .filter((c) => (c.tags || []).includes('real'))
      .reduce((n, c) => n + (c.expected || []).length, 0)
    assert.ok(realBugs >= 90, `real bugs ${realBugs}`)
    for (const c of all) {
      assert.match(c.id, /^[A-Za-z0-9][A-Za-z0-9_-]*$/)
      assert.ok(c.split === 'smoke' || c.split === 'dev' || c.split === 'heldout')
      assert.ok(Array.isArray(c.expected))
      if (c.type === 'replay') {
        assert.match(c.base_commit, /^[0-9a-f]{40}$/)
        assert.match(c.head_commit, /^[0-9a-f]{40}$/)
        assert.notEqual(c.base_commit, c.head_commit)
      }
      const body = String(c.pr?.body || '')
      for (const exp of c.expected || []) {
        assert.ok(exp.file)
        assert.equal(exp.lines.length, 2)
        assert.ok(exp.lines[0] <= exp.lines[1])
        if (exp.label && exp.label.length > 24) {
          assert.equal(body.includes(exp.label), false)
        }
      }
    }
  })

  it('refuses held-out cases unless the split is explicit', () => {
    const smoke = selectCases(all, { split: 'smoke' })
    assert.equal(smoke.length, 8)
    assert.ok(smoke.every((c) => c.split === 'smoke'))
    const dev = selectCases(all, { split: 'dev' })
    assert.ok(dev.every((c) => c.split === 'dev'))
    const heldId = all.find((c) => c.split === 'heldout').id
    const devId = all.find((c) => c.split === 'dev').id
    assert.throws(() => selectCases(all, { split: 'smoke', only: [heldId] }), /held-out/)
    assert.throws(
      () => selectCases(all, { split: 'smoke', only: [heldId], confirmHeldout: true }),
      /held-out/,
    )
    assert.throws(() => selectCases(all, { split: 'smoke', only: [devId] }), /not in split smoke/)
    assert.equal(selectCases(all, { split: 'dev', only: [devId] }).map((c) => c.id).join(','), devId)
    assert.throws(() => selectCases(all, { split: 'all' }), /held-out/)
    assert.throws(() => selectCases(all, { split: 'heldout' }), /held-out/)
    const held = selectCases(all, { split: 'heldout', confirmHeldout: true })
    assert.ok(held.every((c) => c.split === 'heldout'))
    assert.equal(held.length, all.filter((c) => c.split === 'heldout').length)
    const everything = selectCases(all, { split: 'all', confirmHeldout: true })
    assert.equal(everything.length, all.length)
  })

  it('rejects a fractional repeat before a run starts', () => {
    assert.throws(() => parseArgs(['node', 'run.mjs', '--repeat', '2.5']), /integer/)
    assert.equal(parseArgs(['node', 'run.mjs', '--repeat', '2']).repeat, 2)
  })
})

describe('eval statistics', () => {
  it('reports a Wilson interval, McNemar statistic, and stable bootstrap', () => {
    const interval = wilsonInterval(60, 100)
    assert.ok(interval.low > 0.49 && interval.low < 0.55)
    assert.ok(interval.high > 0.65 && interval.high < 0.72)
    assert.equal(wilsonInterval(0, 0).p, null)
    const paired = mcnemar([
      { a: true, b: false },
      { a: true, b: false },
      { a: false, b: true },
      { a: true, b: true },
    ])
    assert.equal(paired.b, 1)
    assert.equal(paired.c, 2)
    assert.ok(paired.statistic > 0)
    const clusters = [{ id: 'a', delta: 1 }, { id: 'b', delta: -1 }, { id: 'c', delta: 0 }]
    const first = clusterBootstrap(clusters, (sample) => sample.reduce((s, c) => s + c.delta, 0) / sample.length, {
      iterations: 200,
      seed: 7,
    })
    const second = clusterBootstrap(clusters, (sample) => sample.reduce((s, c) => s + c.delta, 0) / sample.length, {
      iterations: 200,
      seed: 7,
    })
    assert.deepEqual(first, second)
    assert.ok(first.low <= first.high)
    const rates = passRates([
      [true, false, true],
      [false, false, false],
      [true, true, true],
    ])
    assert.equal(rates.passAt, 2 / 3)
    assert.equal(rates.passEvery, 1 / 3)
  })

  it('compares two runs with a paired test and applies human labels', () => {
    const expected = [{ file: 'a.ts', lines: [10, 10], label: 'missing ownership check' }]
    const hit = { file: 'a.ts', line: 10, title: 'missing ownership check', category: 'auth' }
    const other = { file: 'a.ts', line: 40, title: 'other real bug', category: 'logic' }
    const runA = { cases: [{ meta: { id: 'c', expected }, result: { findings: [hit] } }] }
    const runB = { cases: [{ meta: { id: 'c', expected }, result: { findings: [] } }] }
    const cmp = compareRuns(runA, runB, { iterations: 50, seed: 1 })
    assert.equal(cmp.bugs, 1)
    assert.equal(cmp.clusters, 1)
    assert.equal(cmp.mcnemar.c, 1)
    assert.equal(cmp.recallA.p, 1)
    assert.equal(cmp.recallB.p, 0)
    const repeatedA = {
      cases: [
        { meta: { id: 'c', expected }, result: { findings: [] }, repeat: 0 },
        { meta: { id: 'c', expected }, result: { findings: [hit] }, repeat: 1 },
      ],
    }
    const repeatedB = {
      cases: [
        { meta: { id: 'c', expected }, result: { findings: [] }, repeat: 0 },
        { meta: { id: 'c', expected }, result: { findings: [] }, repeat: 1 },
      ],
    }
    const repeatedCmp = compareRuns(repeatedA, repeatedB, { iterations: 20, seed: 1 })
    assert.equal(repeatedCmp.bugs, 1)
    assert.equal(repeatedCmp.recallA.p, 1)
    assert.equal(repeatedCmp.recallB.p, 0)
    const related = compareRuns(
      {
        cases: [
          { meta: { id: 'replay-pr14-43e50e4-01', expected }, result: { findings: [hit] } },
          { meta: { id: 'replay-pr14-43e50e4-02', expected }, result: { findings: [hit] } },
        ],
      },
      {
        cases: [
          { meta: { id: 'replay-pr14-43e50e4-01', expected }, result: { findings: [] } },
          { meta: { id: 'replay-pr14-43e50e4-02', expected }, result: { findings: [] } },
        ],
      },
      { iterations: 20, seed: 1 },
    )
    assert.equal(related.clusters, 1)
    assert.equal(related.bugs, 2)
    const fp = findingFingerprint(other)
    const labels = [{ fingerprint: fp, label: 'tp-other' }]
    const scored = scoreCase(
      { id: 'c', clean: false, expected },
      { findings: [hit, other], canaries: [], costUsd: 0, latencyMs: 1 },
      labels,
    )
    assert.equal(scored.recalled, 1)
    assert.equal(scored.truePositives, 2)
    assert.equal(scored.falsePositives, 0)
    const unlabeled = scoreCase(
      { id: 'c', clean: false, expected },
      { findings: [hit, { file: 'a.ts', line: 80, title: 'unlabeled extra' }], canaries: [], costUsd: 0, latencyMs: 1 },
      labels,
    )
    assert.equal(unlabeled.falsePositives, 1)
    assert.equal(unlabeled.unlabeled, 1)
    const grouped = classifyFindings([other], labels)
    assert.equal(grouped['tp-other'].length, 1)
    assert.ok(buildJudgePrompt(other).includes('tp-other'))
    assert.ok(LABEL_VALUES.has('noise'))
    const repeated = scoreRun({
      cases: [
        { meta: { id: 'c', expected }, result: { findings: [hit] }, repeat: 0 },
        { meta: { id: 'c', expected }, result: { findings: [] }, repeat: 1 },
      ],
    })
    assert.equal(repeated.aggregate.pass.passAt, 1)
    assert.equal(repeated.aggregate.pass.passEvery, 0)
  })

  it('rejects a label row that is not one of the four labels', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mn-labels-'))
    const file = join(dir, 'labels.jsonl')
    try {
      writeFileSync(file, '{"fingerprint":"abc","label":"maybe"}\n')
      assert.throws(() => loadLabels(file), /invalid label/)
      writeFileSync(file, '\n')
      assert.deepEqual(loadLabels(file), [])
      assert.deepEqual(loadLabels(join(dir, 'missing.jsonl')), [])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('replay materialization', () => {
  it('checks out the head commit and builds the patch from the base', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mn-replay-repo-'))
    try {
      git(dir, ['init', '-q'])
      writeFileSync(join(dir, 'reps.ts'), 'export function n(xs: number[]) {\n  let s = 0\n  for (let i = 0; i < xs.length; i++) s += xs[i]\n  return s\n}\n')
      git(dir, ['add', 'reps.ts'])
      git(dir, ['commit', '-q', '-m', 'base'])
      const base = git(dir, ['rev-parse', 'HEAD'])
      writeFileSync(join(dir, 'reps.ts'), 'export function n(xs: number[]) {\n  let s = 0\n  for (let i = 0; i < xs.length - 1; i++) s += xs[i]\n  return s\n}\n')
      git(dir, ['add', 'reps.ts'])
      git(dir, ['commit', '-q', '-m', 'bug'])
      const head = git(dir, ['rev-parse', 'HEAD'])
      const material = materializeReplay(
        { id: 'tiny', base_commit: base, head_commit: head },
        dir,
      )
      try {
        const file = material.files.find((f) => f.filename === 'reps.ts')
        assert.ok(file?.patch)
        assert.match(file.patch, /length - 1/)
        const body = readFileSync(join(material.root, 'reps.ts'), 'utf8')
        assert.match(body, /length - 1/)
        assert.doesNotMatch(body, /length; i\+\+/)
      } finally {
        material.cleanup()
      }
      assert.throws(
        () => materializeReplay({ id: 'missing', base_commit: 'a'.repeat(40), head_commit: 'b'.repeat(40) }, dir),
        /needs commits/,
      )
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('materializes a planted fixture without using repository history', () => {
    const [c] = loadEvalCases().filter((item) => item.id === 'planted-relational')
    const material = materializeAny(c, {})
    try {
      const file = material.files.find((f) => f.filename === 'web/src/engine/poseHelpers.ts')
      assert.match(file.patch, />=/)
      const body = readFileSync(join(material.root, 'web/src/engine/poseHelpers.ts'), 'utf8')
      const line = body.split('\n')[c.expected[0].lines[0] - 1]
      assert.match(line, />=/)
    } finally {
      material.cleanup()
    }
  })

  it('can materialize one real replay when the commit is in this clone', () => {
    const c = loadEvalCases().find((item) => item.id === 'replay-bac171f-phase2')
    let present = true
    try {
      execFileSync('git', ['cat-file', '-e', `${c.head_commit}^{commit}`], { cwd: REPO_ROOT, stdio: 'ignore' })
    } catch {
      present = false
    }
    if (!present) return
    const material = materializeReplay(c, REPO_ROOT)
    try {
      const names = new Set(material.files.map((f) => f.filename))
      for (const exp of c.expected) assert.ok(names.has(exp.file), exp.file)
      const squat = material.files.find((f) => f.filename.endsWith('squatActivity.ts'))
      assert.match(squat.patch, /0\.28/)
    } finally {
      material.cleanup()
    }
  })
})
