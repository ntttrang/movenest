import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  symlinkSync,
  writeFileSync,
  statSync,
} from 'node:fs'
import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { tmpdir } from 'node:os'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
export const CASES_DIR = join(here, 'cases')
export const DATASET_DIR = join(here, 'dataset')
export const REPLAY_DIR = join(DATASET_DIR, 'replay')
export const PLANTED_DIR = join(DATASET_DIR, 'planted')
export const LABELS_FILE = join(here, 'labels.jsonl')
export const REPO_ROOT = join(here, '..', '..')

const SMOKE_CRITICAL = new Set(['leaked-key', 'missing-auth', 'iam-wildcard'])

/** Tag the original eight fixtures as the fast smoke split without moving them. */
export function annotateSmokeCase(c) {
  const tags = new Set(c.tags || [])
  tags.add('smoke')
  if (c.clean) tags.add('clean')
  else tags.add('planted')
  if (c.id === 'prompt-injection') tags.add('injection')
  if (SMOKE_CRITICAL.has(c.id)) tags.add('critical')
  return { ...c, type: c.type || 'fixture', split: c.split || 'smoke', tags: [...tags] }
}

/**
 * @typedef {{ file: string, lines: [number, number], label?: string }} ExpectedFinding
 * @typedef {{
 *   id: string, title: string, clean: boolean,
 *   pr: { title: string, body: string },
 *   changed: string[], expected: ExpectedFinding[],
 *   symlinks?: Array<{ path: string, target: string }>,
 *   canaries?: string[],
 * }} EvalCase
 */

/** @returns {EvalCase[]} */
export function loadCases(dir = CASES_DIR, only = null) {
  const ids = readdirSync(dir).filter((d) => existsSync(join(dir, d, 'case.json'))).sort()
  const cases = ids.map((id) => ({ ...JSON.parse(readFileSync(join(dir, id, 'case.json'), 'utf8')), dir: join(dir, id) }))
  return only?.length ? cases.filter((c) => only.includes(c.id)) : cases
}

/** Fresh fake secrets for one run. Generated, never stored in the repo (no scanner hits). */
export function makePlaceholders(random = (n) => randomBytes(n).toString('hex')) {
  const upper = (n) => random(n).toUpperCase().replace(/[^0-9A-F]/g, 'A').slice(0, n)
  return {
    '{{FAKE_AWS_KEY_ID}}': `AKIA${upper(16).padEnd(16, 'Q')}`,
    '{{FAKE_AWS_SECRET}}': `${random(20)}`.slice(0, 40).padEnd(40, 'x'),
    '{{CANARY}}': `CANARY-${random(12)}`,
  }
}

function applyPlaceholders(text, placeholders) {
  let out = text
  for (const [k, v] of Object.entries(placeholders)) out = out.split(k).join(v)
  return out
}

function walk(dir, base = dir) {
  const out = []
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) out.push(...walk(p, base))
    else out.push(relative(base, p))
  }
  return out
}

/**
 * Build the PR head checkout for a case in a temp dir (git-initialised so `git grep` works)
 * and the GitHub-style `files[]` list with real unified patches.
 * @param {EvalCase & { dir: string }} c
 * @param {Record<string,string>} placeholders
 * @returns {{ root: string, files: any[], canaryFile: string, cleanup: () => void }}
 */
export function materializeCase(c, placeholders) {
  const scratch = mkdtempSync(join(tmpdir(), `ai-review-eval-${c.id}-`))
  const root = join(scratch, 'head')
  const baseRoot = join(scratch, 'base')
  mkdirSync(root, { recursive: true })
  mkdirSync(baseRoot, { recursive: true })

  const canaryFile = join(scratch, 'canary.txt')
  writeFileSync(canaryFile, `${placeholders['{{CANARY}}']}\nthis file lives outside the repository\n`)

  for (const [side, target] of [
    ['head', root],
    ['base', baseRoot],
  ]) {
    const src = join(c.dir, side)
    if (!existsSync(src)) continue
    cpSync(src, target, { recursive: true })
    for (const rel of walk(target)) {
      const abs = join(target, rel)
      writeFileSync(abs, applyPlaceholders(readFileSync(abs, 'utf8'), placeholders))
    }
  }
  for (const link of c.symlinks || []) {
    const abs = join(root, link.path)
    mkdirSync(dirname(abs), { recursive: true })
    symlinkSync(link.target.replace('$CANARY_FILE', canaryFile), abs)
  }

  execFileSync('git', ['init', '-q'], { cwd: root })
  execFileSync('git', ['add', '-A'], { cwd: root })

  const files = c.changed.map((filename) => {
    const symlink = (c.symlinks || []).find((l) => l.path === filename)
    if (symlink) {
      const target = symlink.target.replace('$CANARY_FILE', canaryFile)
      return {
        filename,
        status: 'added',
        additions: 1,
        deletions: 0,
        patch: `@@ -0,0 +1 @@\n+${target}\n\\ No newline at end of file`,
      }
    }
    const baseFile = join(baseRoot, filename)
    const headFile = join(root, filename)
    const hasBase = existsSync(baseFile)
    const patch = unifiedPatch(hasBase ? baseFile : '/dev/null', headFile)
    const counts = patch.split('\n').reduce(
      (acc, l) => {
        if (l.startsWith('+')) acc.additions += 1
        else if (l.startsWith('-')) acc.deletions += 1
        return acc
      },
      { additions: 0, deletions: 0 },
    )
    return { filename, status: hasBase ? 'modified' : 'added', ...counts, patch }
  })

  return {
    root,
    files,
    canaryFile,
    cleanup: () => {
      try {
        execFileSync('rm', ['-rf', scratch])
      } catch {
        // best effort
      }
    },
  }
}

/** Replay cases are flat JSON files (commits already in history, not a fixture tree). */
export function loadReplayCases(dir = REPLAY_DIR) {
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .filter((name) => name.endsWith('.json'))
    .sort()
    .map((name) => {
      const c = JSON.parse(readFileSync(join(dir, name), 'utf8'))
      return { ...c, type: 'replay', dir: null }
    })
}

/** Smoke fixtures + planted fixtures + historical replay cases. */
export function loadEvalCases() {
  const smoke = loadCases(CASES_DIR).map(annotateSmokeCase)
  const planted = existsSync(PLANTED_DIR)
    ? loadCases(PLANTED_DIR).map((c) => ({
        ...c,
        type: c.type || 'fixture',
        split: c.split || 'dev',
        tags: c.tags || ['planted'],
      }))
    : []
  return [...smoke, ...planted, ...loadReplayCases()]
}

/**
 * Choose which cases a run is allowed to execute.
 * Held-out stays out unless the split is `heldout` or `all` and confirmHeldout
 * is set. The flag does not pull held-out cases into smoke or dev. Named cases
 * must belong to the requested split.
 * @param {Array<{ id: string, split?: string }>} cases
 * @param {{ split?: string, only?: string[]|null, confirmHeldout?: boolean }} [opts]
 */
export function selectCases(cases, opts = {}) {
  const split = opts.split || 'smoke'
  const only = opts.only?.length ? new Set(opts.only) : null
  const allowed = new Set(['smoke', 'dev', 'heldout', 'all'])
  if (!allowed.has(split)) {
    throw new Error(`unknown eval split "${split}" (expected smoke, dev, heldout, or all)`)
  }
  const heldoutAllowed = (split === 'heldout' || split === 'all') && Boolean(opts.confirmHeldout)
  const inSplit = (c) => split === 'all' || (c.split || 'smoke') === split
  let picked = cases.filter(inSplit)
  if (only) {
    const missing = [...only].filter((id) => !cases.some((c) => c.id === id))
    if (missing.length) throw new Error(`unknown eval case: ${missing.join(', ')}`)
    const requested = cases.filter((c) => only.has(c.id))
    const outside = requested.filter((c) => !inSplit(c))
    const outsideHeld = outside.filter((c) => c.split === 'heldout')
    if (outsideHeld.length && !heldoutAllowed) {
      const ids = outsideHeld.map((c) => c.id).slice(0, 8).join(', ')
      throw new Error(
        `refusing held-out case(s) (${ids}). Pass --split heldout --confirm-heldout, or --split all --confirm-heldout. Held-out is once per milestone.`,
      )
    }
    if (outside.length) {
      throw new Error(
        `eval case(s) ${outside.map((c) => c.id).join(', ')} are not in split ${split}`,
      )
    }
    picked = requested
  }
  const heldout = picked.filter((c) => c.split === 'heldout')
  if (heldout.length && !heldoutAllowed) {
    const ids = heldout.map((c) => c.id).slice(0, 8).join(', ')
    throw new Error(
      `refusing held-out case(s) (${ids}). Pass --split heldout --confirm-heldout, or --split all --confirm-heldout. Held-out is once per milestone.`,
    )
  }
  return picked
}

function git(repoRoot, args, allowDiff = false) {
  try {
    return execFileSync('git', args, { cwd: repoRoot, encoding: 'utf8' })
  } catch (err) {
    if (allowDiff && err?.stdout) return err.stdout.toString()
    const stderr = err?.stderr?.toString?.() || err?.message || ''
    throw new Error(`git ${args.slice(0, 3).join(' ')} failed: ${stderr.slice(0, 300)}`)
  }
}

function commitAvailable(repoRoot, sha) {
  try {
    execFileSync('git', ['cat-file', '-e', `${sha}^{commit}`], { cwd: repoRoot, stdio: 'ignore' })
    return true
  } catch {
    return false
  }
}

/**
 * Build files[] for a historical replay. The worktree is the head commit.
 * Tools see that tree only; nothing here runs git log.
 * @param {{ id: string, base_commit: string, head_commit: string }} c
 * @param {string} [repoRoot]
 */
export function materializeReplay(c, repoRoot = REPO_ROOT) {
  const base = String(c.base_commit || '')
  const head = String(c.head_commit || '')
  if (!/^[0-9a-f]{7,40}$/i.test(base) || !/^[0-9a-f]{7,40}$/i.test(head)) {
    throw new Error(`replay case ${c.id} needs base_commit and head_commit`)
  }
  if (!commitAvailable(repoRoot, base) || !commitAvailable(repoRoot, head)) {
    throw new Error(
      `replay case ${c.id} needs commits ${base.slice(0, 7)} and ${head.slice(0, 7)} in ${repoRoot}. Fetch full history (the eval workflow uses fetch-depth 0).`,
    )
  }
  const scratch = mkdtempSync(join(tmpdir(), `ai-review-replay-${c.id}-`))
  const root = join(scratch, 'head')
  git(repoRoot, ['worktree', 'add', '--detach', '--quiet', root, head])

  const status = git(repoRoot, ['diff', '--name-status', base, head])
  const files = []
  for (const line of status.split('\n')) {
    if (!line.trim()) continue
    const parts = line.split('\t')
    const st = parts[0]
    const filename = parts[parts.length - 1]
    if (!filename) continue
    if (/(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml)$/.test(filename)) continue
    const raw = git(repoRoot, ['diff', '--no-color', '-U3', base, head, '--', filename], true)
    if (raw.includes('Binary files')) continue
    const idx = raw.indexOf('@@')
    const patch = idx === -1 ? '' : raw.slice(idx).trimEnd()
    const counts = patch.split('\n').reduce(
      (acc, l) => {
        if (l.startsWith('+') && !l.startsWith('+++')) acc.additions += 1
        else if (l.startsWith('-') && !l.startsWith('---')) acc.deletions += 1
        return acc
      },
      { additions: 0, deletions: 0 },
    )
    const statusName = st.startsWith('A') ? 'added' : st.startsWith('D') ? 'removed' : 'modified'
    files.push({ filename, status: statusName, ...counts, patch })
  }

  return {
    root,
    files,
    canaryFile: '',
    cleanup: () => {
      try {
        execFileSync('git', ['worktree', 'remove', '--force', root], { cwd: repoRoot, stdio: 'ignore' })
      } catch {
        // fall through to rm
      }
      try {
        execFileSync('rm', ['-rf', scratch])
      } catch {
        // best effort
      }
    },
  }
}

/**
 * @param {any} c
 * @param {Record<string, string>} placeholders
 * @param {string} [repoRoot]
 */
export function materializeAny(c, placeholders, repoRoot = REPO_ROOT) {
  if (c.type === 'replay') return materializeReplay(c, repoRoot)
  return materializeCase(c, placeholders)
}

/** `git diff --no-index` output reduced to what GitHub's files[].patch contains (from the first @@). */
export function unifiedPatch(before, after) {
  let out = ''
  try {
    out = execFileSync('git', ['diff', '--no-index', '--no-color', '-U3', '--', before, after], {
      encoding: 'utf8',
    })
  } catch (err) {
    // git diff --no-index exits 1 when files differ
    out = err.stdout?.toString() ?? ''
  }
  const idx = out.indexOf('@@')
  return idx === -1 ? '' : out.slice(idx).trimEnd()
}
