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
export const REPO_ROOT = join(here, '..', '..')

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
