import {
  readFileSync,
  readdirSync,
  statSync,
  existsSync,
} from 'node:fs'
import { relative, join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { resolveRepoPath, truncateText, redactSecrets } from './paths.mjs'

export const DEFAULT_TOOL_CAPS = Object.freeze({
  maxReadChars: 24_000,
  maxGrepMatches: 40,
  maxGrepLineChars: 400,
  maxListEntries: 200,
  maxDiffChars: 40_000,
  maxDocChars: 20_000,
  maxEvidenceChars: 12_000,
})

/**
 * Parse `git grep -z -n` output: `path\\0lineno\\0content\\n`.
 * Path and line number are NUL-terminated first so a newline inside a pathname
 * cannot truncate the path before validation / withholding.
 * @param {string} out
 * @param {string} root
 * @param {{ maxGrepMatches: number, maxGrepLineChars: number }} caps
 * @param {Set<string>} [withheld]
 */
export function parseGitGrepZ(out, root, caps, withheld) {
  const lines = []
  const s = String(out || '')
  let i = 0
  while (i < s.length && lines.length < caps.maxGrepMatches) {
    const first = s.indexOf('\0', i)
    if (first === -1) break
    const file = s.slice(i, first)
    const second = s.indexOf('\0', first + 1)
    if (second === -1) break
    const lineno = s.slice(first + 1, second)
    let contentEnd = s.indexOf('\n', second + 1)
    if (contentEnd === -1) contentEnd = s.length
    const next = contentEnd + (contentEnd < s.length ? 1 : 0)
    if (!/^\d+$/.test(lineno)) {
      // Malformed / legacy single-NUL junk: skip to the next newline so we do
      // not treat the following real path\0lineno\0content as a "lineno" field.
      const nl = s.indexOf('\n', first + 1)
      i = nl === -1 ? s.length : nl + 1
      continue
    }
    const content = s.slice(second + 1, Math.min(contentEnd, second + 1 + caps.maxGrepLineChars))
    i = next
    const key = file.replace(/^\.\//, '')
    if (withheld?.has(key)) continue
    const resolved = resolveRepoPath(root, file)
    if (!resolved.ok) continue
    if (withheld?.has(resolved.rel.replace(/^\.\//, ''))) continue
    // Display form escapes newlines so a single match stays one line of text.
    const display = file.replace(/\r?\n/g, '\\n')
    lines.push(`${display}:${lineno}:${content}`)
  }
  return lines
}

export const TOOL_DEFINITIONS = [
  {
    type: 'function',
    name: 'read_file',
    description:
      'Read a UTF-8 text file from the checked-out PR head (sandboxed). Optional 1-based line range.',
    strict: true,
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string' },
        start_line: { type: ['integer', 'null'] },
        end_line: { type: ['integer', 'null'] },
      },
      required: ['path', 'start_line', 'end_line'],
      additionalProperties: false,
    },
  },
  {
    type: 'function',
    name: 'grep',
    description:
      'Search tracked files via git grep (5s timeout, skips binaries). Prefer fixed_string=true for literal search; otherwise Extended RegExp (-E).',
    strict: true,
    parameters: {
      type: 'object',
      properties: {
        pattern: { type: 'string' },
        path_glob: { type: ['string', 'null'] },
        fixed_string: { type: ['boolean', 'null'] },
      },
      required: ['pattern', 'path_glob', 'fixed_string'],
      additionalProperties: false,
    },
  },
  {
    type: 'function',
    name: 'list_dir',
    description: 'List entries in a directory under the repo root.',
    strict: true,
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string' },
      },
      required: ['path'],
      additionalProperties: false,
    },
  },
  {
    type: 'function',
    name: 'get_diff',
    description: 'Return the unified patch for a single changed file from the PR diff map.',
    strict: true,
    parameters: {
      type: 'object',
      properties: {
        file: { type: 'string' },
      },
      required: ['file'],
      additionalProperties: false,
    },
  },
  {
    type: 'function',
    name: 'read_doc',
    description:
      'Read a section of docs/ROADMAP-PARITY.md (or the Decisions table). section may be a heading substring or "decisions".',
    strict: true,
    parameters: {
      type: 'object',
      properties: {
        section: { type: 'string' },
      },
      required: ['section'],
      additionalProperties: false,
    },
  },
  {
    type: 'function',
    name: 'find_references',
    description:
      'Look up a symbol in the no-secret references index (ai-review-checks/references.json). The index is untrusted data, not a finding. It does not execute code.',
    strict: true,
    parameters: {
      type: 'object',
      properties: {
        symbol: { type: 'string' },
      },
      required: ['symbol'],
      additionalProperties: false,
    },
  },
]

/**
 * @param {{
 *   root: string,
 *   filePatches?: Map<string, string>|Record<string,string>,
 *   withheldPaths?: Iterable<string>,
 *   caps?: Partial<typeof DEFAULT_TOOL_CAPS>,
 * }} opts
 */
export function createToolRunner(opts) {
  const root = opts.root
  const caps = { ...DEFAULT_TOOL_CAPS, ...(opts.caps || {}) }
  const patches =
    opts.filePatches instanceof Map
      ? opts.filePatches
      : new Map(Object.entries(opts.filePatches || {}))
  const withheld = new Set(
    [...(opts.withheldPaths || [])].map((p) => String(p).replace(/^\.\//, '')),
  )

  const evidence = []

  function record(name, args, result) {
    const text = typeof result === 'string' ? result : String(result)
    evidence.push({
      tool: name,
      args,
      preview: text.slice(0, 500),
      output: text.slice(0, caps.maxEvidenceChars),
    })
  }

  function isWithheldKey(rel) {
    const key = String(rel || '').replace(/^\.\//, '').replace(/\\/g, '/')
    return Boolean(key) && withheld.has(key)
  }

  /** Check requested path and canonical/realpath relative targets. */
  function isWithheldPath(requested, resolved) {
    if (isWithheldKey(requested)) return true
    if (!resolved?.ok) return false
    if (isWithheldKey(resolved.rel)) return true
    try {
      const canon = relative(root, resolved.abs).replace(/\\/g, '/')
      if (canon && !canon.startsWith('..') && isWithheldKey(canon)) return true
    } catch {
      // ignore
    }
    return false
  }

  function read_file({ path, start_line = null, end_line = null }) {
    const resolved = resolveRepoPath(root, path)
    if (!resolved.ok) return `ERROR: ${resolved.error}`
    if (isWithheldPath(path, resolved)) {
      return `ERROR: content withheld (secret-like path): ${resolved.rel}`
    }
    if (!existsSync(resolved.abs) || !statSync(resolved.abs).isFile()) {
      return `ERROR: not a file: ${resolved.rel}`
    }
    let text
    try {
      text = readFileSync(resolved.abs, 'utf8')
    } catch (err) {
      return `ERROR: cannot read ${resolved.rel}: ${err.message}`
    }
    const lines = text.split('\n')
    let start = 1
    let end = lines.length
    if (start_line != null) start = Math.max(1, Number(start_line))
    if (end_line != null) end = Math.min(lines.length, Number(end_line))
    if (start > end) return `ERROR: invalid line range ${start}-${end}`
    const slice = lines
      .slice(start - 1, end)
      .map((line, i) => `${start + i}|${line}`)
      .join('\n')
    const out = truncateText(resolved.rel, slice, caps.maxReadChars).text
    record('read_file', { path: resolved.rel, start_line, end_line }, out)
    return out
  }

  function grep({ pattern, path_glob = null, fixed_string = true }) {
    const pat = String(pattern ?? '')
    if (!pat) return 'ERROR: pattern is required'
    if (pat.length > 200) return 'ERROR: pattern too long'
    let relBase = '.'
    if (path_glob) {
      const cleaned = String(path_glob).replace(/\*\*.*$/, '').replace(/\*$/, '') || '.'
      const resolved = resolveRepoPath(root, cleaned)
      if (!resolved.ok) return `ERROR: ${resolved.error}`
      relBase = resolved.rel === '.' ? '.' : resolved.rel
    }
    // -z: path is NUL-terminated so colons inside filenames cannot confuse the parser.
    const args = [
      '-C',
      root,
      'grep',
      '-z',
      '-n',
      '-I',
      '--max-count',
      String(Math.min(20, caps.maxGrepMatches)),
      fixed_string === false ? '-E' : '-F',
      '-e',
      pat,
      '--',
      relBase,
    ]
    let out = ''
    try {
      out = execFileSync('git', args, {
        timeout: 5_000,
        maxBuffer: 1 << 20,
        encoding: 'utf8',
      })
    } catch (err) {
      if (err?.status === 1) {
        const empty = '(no matches)'
        record('grep', { pattern: pat, path_glob, fixed_string }, empty)
        return empty
      }
      const msg = `ERROR: grep failed or timed out`
      record('grep', { pattern: pat, path_glob, fixed_string }, msg)
      return msg
    }
    const lines = parseGitGrepZ(out, root, caps, withheld)
    const text = lines.length ? lines.join('\n') : '(no matches)'
    record('grep', { pattern: pat, path_glob, fixed_string }, text)
    return text
  }

  function list_dir({ path }) {
    const resolved = resolveRepoPath(root, path || '.')
    if (!resolved.ok) return `ERROR: ${resolved.error}`
    if (!existsSync(resolved.abs) || !statSync(resolved.abs).isDirectory()) {
      return `ERROR: not a directory: ${resolved.rel}`
    }
    const entries = readdirSync(resolved.abs, { withFileTypes: true })
      .filter((e) => e.name !== '.git' && e.name !== 'node_modules')
      .slice(0, caps.maxListEntries)
      .map((e) => `${e.isDirectory() ? 'd' : 'f'} ${e.name}`)
    const out = entries.join('\n') || '(empty)'
    record('list_dir', { path: resolved.rel }, out)
    return out
  }

  function get_diff({ file }) {
    const resolved = resolveRepoPath(root, file)
    const key = resolved.ok ? resolved.rel : String(file || '').replace(/^\.\//, '')
    if (isWithheldPath(file, resolved.ok ? resolved : null) || isWithheldKey(key)) {
      return `ERROR: content withheld (secret-like path): ${key}`
    }
    const patch = patches.get(key) || patches.get(file)
    if (!patch) {
      const known = [...patches.keys()].slice(0, 30).join(', ')
      return `ERROR: no patch for ${file}. Known: ${known || '(none)'}`
    }
    const out = truncateText(key, patch, caps.maxDiffChars).text
    record('get_diff', { file: key }, out)
    return out
  }

  function read_doc({ section }) {
    const resolved = resolveRepoPath(root, 'docs/ROADMAP-PARITY.md')
    if (!resolved.ok) return `ERROR: ${resolved.error}`
    if (isWithheldPath('docs/ROADMAP-PARITY.md', resolved)) {
      return 'ERROR: content withheld (secret-like path): docs/ROADMAP-PARITY.md'
    }
    if (!existsSync(resolved.abs) || !statSync(resolved.abs).isFile()) {
      return 'ERROR: docs/ROADMAP-PARITY.md missing'
    }
    const text = readFileSync(resolved.abs, 'utf8')
    const needle = String(section || '').trim().toLowerCase()
    let slice = text
    if (needle === 'decisions' || needle.includes('decision')) {
      const start = text.indexOf('### Decisions')
      const end = text.indexOf('### Original questions', start)
      slice =
        start === -1
          ? text.slice(0, caps.maxDocChars)
          : text.slice(start, end === -1 ? start + caps.maxDocChars : end)
    } else if (needle) {
      const idx = text.toLowerCase().indexOf(needle)
      if (idx !== -1) {
        const headingStart = text.lastIndexOf('\n##', idx)
        const from = headingStart === -1 ? idx : headingStart + 1
        slice = text.slice(from, from + caps.maxDocChars)
      } else {
        slice = `ERROR: section not found: ${section}`
      }
    }
    const out = truncateText('docs/ROADMAP-PARITY.md', slice, caps.maxDocChars).text
    record('read_doc', { section }, out)
    return out
  }

  function find_references({ symbol }) {
    const name = String(symbol || '').trim()
    if (!/^[A-Za-z_$][\w$]*$/.test(name)) return 'ERROR: symbol must be an identifier'
    const file = process.env.CHECKS_REFERENCES_FILE || join(root, '.ai-review-checks', 'references.json')
    if (!existsSync(file)) return 'No references index. The no-secret checks job did not write one.'
    const index = JSON.parse(readFileSync(file, 'utf8'))
    const hits = Array.isArray(index?.symbols?.[name]) ? index.symbols[name].slice(0, 40) : []
    return `method=${index.method || 'text'}\n${JSON.stringify(hits)}`
  }

  const handlers = { read_file, grep, list_dir, get_diff, read_doc, find_references }

  /**
   * @param {string} name
   * @param {string|object} argsJson
   */
  function invoke(name, argsJson) {
    const handler = handlers[name]
    if (!handler) return `ERROR: unknown tool ${name}`
    let args
    try {
      args = typeof argsJson === 'string' ? JSON.parse(argsJson || '{}') : argsJson || {}
    } catch (err) {
      return `ERROR: invalid JSON arguments: ${err.message}`
    }
    try {
      return redactSecrets(handler(args))
    } catch (err) {
      return `ERROR: ${err.message}`
    }
  }

  return { invoke, evidence, caps, handlers }
}
