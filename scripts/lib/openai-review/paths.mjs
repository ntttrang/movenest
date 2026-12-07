import { resolve, relative, normalize, sep, isAbsolute } from 'node:path'

/** Relative path prefixes / names that tools must never touch. */
export const BLOCKED_PATH_SEGMENTS = new Set([
  '.git',
  'node_modules',
  '.env',
  '.env.local',
  '.env.production',
  'secrets',
])

const BLOCKED_BASENAME_REGEXES = [
  /^\.env(\..+)?$/i,
  /.*secret.*/i,
  /.*credentials.*/i,
  /id_rsa/i,
  /\.pem$/i,
]

/**
 * Normalize a repo-relative path and reject escapes / blocked areas.
 * @param {string} root Absolute repo root
 * @param {string} requested User-supplied path (relative preferred)
 * @returns {{ ok: true, abs: string, rel: string } | { ok: false, error: string }}
 */
export function resolveRepoPath(root, requested) {
  if (typeof requested !== 'string' || !requested.trim()) {
    return { ok: false, error: 'path is required' }
  }
  const trimmed = requested.trim()
  if (trimmed.includes('\0')) {
    return { ok: false, error: 'path contains null byte' }
  }

  const rootAbs = resolve(root)
  const candidate = isAbsolute(trimmed)
    ? resolve(trimmed)
    : resolve(rootAbs, trimmed)
  const rel = relative(rootAbs, candidate)

  if (rel.startsWith('..') || isAbsolute(rel)) {
    return { ok: false, error: 'path escapes repository root' }
  }

  const parts = normalize(rel).split(/[/\\]/).filter(Boolean)
  for (const part of parts) {
    if (part === '..') {
      return { ok: false, error: 'path escapes repository root' }
    }
    if (BLOCKED_PATH_SEGMENTS.has(part)) {
      return { ok: false, error: `path blocked: ${part}` }
    }
    if (BLOCKED_BASENAME_REGEXES.some((re) => re.test(part))) {
      return { ok: false, error: `path blocked: ${part}` }
    }
  }

  // Block any path under node_modules / .git even if oddly joined
  const relPosix = parts.join('/')
  if (
    relPosix === '.git' ||
    relPosix.startsWith('.git/') ||
    relPosix === 'node_modules' ||
    relPosix.startsWith('node_modules/') ||
    parts.includes('node_modules') ||
    parts.includes('.git')
  ) {
    return { ok: false, error: 'path blocked: sensitive directory' }
  }

  return { ok: true, abs: candidate, rel: parts.join('/') || '.' }
}

/**
 * @param {string} rel
 * @param {number} maxChars
 */
export function truncateText(rel, text, maxChars) {
  if (text.length <= maxChars) {
    return { text, truncated: false }
  }
  return {
    text: `${text.slice(0, maxChars)}\n\n… truncated ${text.length - maxChars} chars from ${rel}`,
    truncated: true,
  }
}

export function toPosix(p) {
  return p.split(sep).join('/')
}
