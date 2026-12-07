import {
  readFileSync,
  readdirSync,
  statSync,
  existsSync,
} from 'node:fs'
import { join, relative } from 'node:path'
import { resolveRepoPath, truncateText, redactSecrets } from './paths.mjs'

export const DEFAULT_TOOL_CAPS = Object.freeze({
  maxReadChars: 24_000,
  maxGrepMatches: 40,
  maxGrepLineChars: 400,
  maxListEntries: 200,
  maxDiffChars: 40_000,
  maxDocChars: 20_000,
})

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
      'Search file contents under the repo (or a path_glob directory prefix) for a JS RegExp pattern.',
    strict: true,
    parameters: {
      type: 'object',
      properties: {
        pattern: { type: 'string' },
        path_glob: { type: ['string', 'null'] },
      },
      required: ['pattern', 'path_glob'],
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
]

/**
 * @param {{ root: string, filePatches?: Map<string, string>|Record<string,string>, caps?: Partial<typeof DEFAULT_TOOL_CAPS> }} opts
 */
export function createToolRunner(opts) {
  const root = opts.root
  const caps = { ...DEFAULT_TOOL_CAPS, ...(opts.caps || {}) }
  const patches =
    opts.filePatches instanceof Map
      ? opts.filePatches
      : new Map(Object.entries(opts.filePatches || {}))

  const evidence = []

  function record(name, args, result) {
    evidence.push({
      tool: name,
      args,
      preview: typeof result === 'string' ? result.slice(0, 500) : String(result).slice(0, 500),
    })
  }

  function read_file({ path, start_line = null, end_line = null }) {
    const resolved = resolveRepoPath(root, path)
    if (!resolved.ok) return `ERROR: ${resolved.error}`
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

  function walkFiles(dirAbs, acc) {
    let entries
    try {
      entries = readdirSync(dirAbs, { withFileTypes: true })
    } catch {
      return
    }
    for (const ent of entries) {
      if (ent.name === '.git' || ent.name === 'node_modules') continue
      const abs = join(dirAbs, ent.name)
      const rel = relative(root, abs).split('\\').join('/')
      const check = resolveRepoPath(root, rel)
      if (!check.ok) continue
      if (ent.isDirectory()) walkFiles(abs, acc)
      else if (ent.isFile()) acc.push(check)
    }
  }

  function grep({ pattern, path_glob = null }) {
    let re
    try {
      re = new RegExp(pattern, 'g')
    } catch (err) {
      return `ERROR: invalid regexp: ${err.message}`
    }
    let base = root
    if (path_glob) {
      const resolved = resolveRepoPath(root, path_glob.replace(/\*\*.*$/, '').replace(/\*$/, '') || '.')
      if (!resolved.ok) return `ERROR: ${resolved.error}`
      base = resolved.abs
      if (existsSync(base) && statSync(base).isFile()) {
        base = join(base, '..')
      }
    }
    const files = []
    if (existsSync(base)) walkFiles(base, files)
    const matches = []
    for (const file of files) {
      let text
      try {
        text = readFileSync(file.abs, 'utf8')
      } catch {
        continue
      }
      const lines = text.split('\n')
      for (let i = 0; i < lines.length; i++) {
        re.lastIndex = 0
        if (!re.test(lines[i])) continue
        const line = lines[i].slice(0, caps.maxGrepLineChars)
        matches.push(`${file.rel}:${i + 1}:${line}`)
        if (matches.length >= caps.maxGrepMatches) {
          const out = `${matches.join('\n')}\n… match cap ${caps.maxGrepMatches} reached`
          record('grep', { pattern, path_glob }, out)
          return out
        }
      }
    }
    const out = matches.length ? matches.join('\n') : '(no matches)'
    record('grep', { pattern, path_glob }, out)
    return out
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
    const docPath = join(root, 'docs', 'ROADMAP-PARITY.md')
    if (!existsSync(docPath)) return 'ERROR: docs/ROADMAP-PARITY.md missing'
    const text = readFileSync(docPath, 'utf8')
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

  const handlers = { read_file, grep, list_dir, get_diff, read_doc }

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
