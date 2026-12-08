import { existsSync, readFileSync } from 'node:fs'

/**
 * Per-path review guidance is loaded from `.coderabbit.yaml` `reviews.path_instructions`
 * so CodeRabbit and the OpenAI reviewer share one source of truth. The workflow has no
 * `npm install`, so this is a small purpose-built reader for that one block shape
 * (`- path: "glob"` + `instructions: |` literal block), not a general YAML parser.
 */

/**
 * @param {string} yamlText
 * @returns {Array<{ path: string, instructions: string }>}
 */
export function parsePathInstructions(yamlText) {
  const lines = String(yamlText ?? '').split(/\r?\n/)
  const startIdx = lines.findIndex((l) => /^\s*path_instructions:\s*$/.test(l))
  if (startIdx === -1) return []
  const baseIndent = lines[startIdx].match(/^\s*/)[0].length

  const out = []
  let current = null
  let collecting = false
  let blockIndent = -1

  for (let i = startIdx + 1; i < lines.length; i++) {
    const line = lines[i]
    const indent = line.match(/^\s*/)[0].length
    if (line.trim() && indent <= baseIndent && !/^\s*-/.test(line)) break

    const pathMatch = /^\s*-\s*path:\s*(.+?)\s*$/.exec(line)
    if (pathMatch) {
      if (current) out.push(current)
      current = {
        path: pathMatch[1].replace(/^["']|["']$/g, ''),
        instructions: '',
      }
      collecting = false
      blockIndent = -1
      continue
    }
    if (!current) continue

    if (!collecting) {
      if (/^\s*instructions:\s*[|>][+-]?\s*$/.test(line)) {
        collecting = true
        blockIndent = -1
      } else {
        const inline = /^\s*instructions:\s*(.+?)\s*$/.exec(line)
        if (inline) current.instructions = inline[1].replace(/^["']|["']$/g, '')
      }
      continue
    }

    if (!line.trim()) {
      current.instructions += '\n'
      continue
    }
    if (blockIndent === -1) blockIndent = indent
    if (indent < blockIndent) {
      collecting = false
      i -= 1
      continue
    }
    current.instructions += `${line.slice(blockIndent)}\n`
  }
  if (current) out.push(current)

  return out
    .map((e) => ({
      path: e.path,
      instructions: e.instructions.replace(/\s+/g, ' ').trim(),
    }))
    .filter((e) => e.path && e.instructions)
}

function expandBraces(glob) {
  const m = /\{([^{}]+)\}/.exec(glob)
  if (!m) return [glob]
  return m[1]
    .split(',')
    .flatMap((alt) => expandBraces(glob.slice(0, m.index) + alt + glob.slice(m.index + m[0].length)))
}

function globToRegExp(glob) {
  let re = ''
  for (let i = 0; i < glob.length; i++) {
    const ch = glob[i]
    if (ch === '*' && glob[i + 1] === '*') {
      if (glob[i + 2] === '/') {
        re += '(?:.*/)?'
        i += 2
      } else {
        re += '.*'
        i += 1
      }
    } else if (ch === '*') {
      re += '[^/]*'
    } else if (ch === '?') {
      re += '[^/]'
    } else {
      re += ch.replace(/[.+^${}()|[\]\\]/g, '\\$&')
    }
  }
  return new RegExp(`^${re}$`)
}

/** @param {string} glob @param {string} file */
export function matchesGlob(glob, file) {
  return expandBraces(glob).some((g) => globToRegExp(g).test(file))
}

/**
 * Load path_instructions from `.coderabbit.yaml`.
 * @param {string} configPath
 */
export function loadPathInstructions(configPath) {
  try {
    if (!configPath || !existsSync(configPath)) return []
    return parsePathInstructions(readFileSync(configPath, 'utf8'))
  } catch {
    return []
  }
}

/**
 * @param {string[]} files changed files
 * @param {Array<{ path: string, instructions: string }>} entries
 * @returns {string}
 */
export function pathGuidanceForFiles(files, entries = []) {
  const matched = []
  for (const entry of entries) {
    const hits = (files || []).filter((f) => matchesGlob(entry.path, f))
    if (!hits.length) continue
    matched.push(`${entry.path} — ${entry.instructions}`)
  }
  return matched.join('\n\n')
}
