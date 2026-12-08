import { realpathSync } from 'node:fs'
import { resolve, relative, normalize, sep, isAbsolute } from 'node:path'

/** Relative path prefixes / names that tools must never touch. */
export const BLOCKED_PATH_SEGMENTS = new Set([
  '.git',
  'node_modules',
  '.env',
  '.env.local',
  '.env.production',
])

/** Block secret *material* files — not source like secrets.ts / getCredentials.ts. */
const BLOCKED_BASENAME_REGEXES = [
  /^\.env(\.(?!(example|sample|template)$).+)?$/i,
  /secret.*\.(json|ya?ml|txt|env)$/i,
  /^credentials(\.json)?$/i,
  /id_(rsa|dsa|ecdsa|ed25519)/i,
  /\.(pem|key|p12|pfx|keystore|jks)$/i,
  /^\.(npmrc|netrc|pgpass)$/i,
]

/**
 * True when a repo-relative path names secret material (checked lexically,
 * without touching the filesystem). Used to withhold such patches from the model.
 * @param {string} rel
 */
export function isSecretMaterialPath(rel) {
  const parts = String(rel ?? '')
    .split(/[/\\]/)
    .filter(Boolean)
  return parts.some(
    (p) => BLOCKED_PATH_SEGMENTS.has(p) || BLOCKED_BASENAME_REGEXES.some((re) => re.test(p)),
  )
}

function pathPartsBlocked(parts) {
  for (const part of parts) {
    if (part === '..') return 'path escapes repository root'
    if (BLOCKED_PATH_SEGMENTS.has(part)) return `path blocked: ${part}`
    if (BLOCKED_BASENAME_REGEXES.some((re) => re.test(part))) {
      return `path blocked: ${part}`
    }
  }
  if (
    parts.includes('node_modules') ||
    parts.includes('.git') ||
    parts[0] === 'node_modules' ||
    parts[0] === '.git'
  ) {
    return 'path blocked: sensitive directory'
  }
  return null
}

/**
 * Normalize a repo-relative path and reject escapes / blocked areas / symlink escapes.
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
  let rootReal = rootAbs
  try {
    rootReal = realpathSync(rootAbs)
  } catch {
    // root may not exist in some unit tests that only check lexical rejects
  }

  const candidate = isAbsolute(trimmed)
    ? resolve(trimmed)
    : resolve(rootAbs, trimmed)
  const rel = relative(rootAbs, candidate)

  if (rel.startsWith('..') || isAbsolute(rel)) {
    return { ok: false, error: 'path escapes repository root' }
  }

  const parts = normalize(rel).split(/[/\\]/).filter(Boolean)
  const lexicalBlock = pathPartsBlocked(parts)
  if (lexicalBlock) return { ok: false, error: lexicalBlock }

  // Resolve symlinks and re-check containment (defense against symlink escape).
  let real
  try {
    real = realpathSync(candidate)
  } catch {
    // Target may not exist yet (e.g. list_dir parent) — keep lexical abs.
    return { ok: true, abs: candidate, rel: parts.join('/') || '.' }
  }

  const realRel = relative(rootReal, real)
  if (realRel.startsWith('..') || isAbsolute(realRel)) {
    return {
      ok: false,
      error: 'path resolves outside the repository or to a blocked file',
    }
  }
  const realParts = realRel.split(/[/\\]/).filter(Boolean)
  const realBlock = pathPartsBlocked(realParts)
  if (realBlock) {
    return {
      ok: false,
      error: 'path resolves outside the repository or to a blocked file',
    }
  }

  return { ok: true, abs: real, rel: parts.join('/') || '.' }
}

/**
 * Redact secrets from tool/model text before it can reach PR comments.
 * @param {string} text
 * @param {{ openaiKey?: string, githubToken?: string }} [secrets]
 */
export function redactSecrets(text, secrets = {}) {
  let out = String(text ?? '')
  const extras = [
    secrets.openaiKey,
    secrets.githubToken,
    process.env.OPENAI_API_KEY,
    process.env.GITHUB_TOKEN,
  ].filter((v) => typeof v === 'string' && v.length >= 8)

  for (const value of extras) {
    out = out.split(value).join('[REDACTED]')
  }
  out = out
    .replace(/\bsk-[A-Za-z0-9_-]{10,}\b/g, '[REDACTED_OPENAI_KEY]')
    .replace(/\bgh[pousr]_[A-Za-z0-9_]{10,}\b/g, '[REDACTED_GITHUB_TOKEN]')
    .replace(/\bgithub_pat_[A-Za-z0-9_]{10,}\b/g, '[REDACTED_GITHUB_PAT]')
    .replace(/\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g, '[REDACTED_AWS_KEY_ID]')
    .replace(
      /((?:secret|token|passw(?:or)?d|api[_-]?key|access[_-]?key)[A-Za-z0-9_]*["']?\s*[:=]\s*["'])([A-Za-z0-9/+_=-]{16,})(["'])/gi,
      '$1[REDACTED]$3',
    )
  return out
}

/**
 * Sanitize model-controlled prose before posting as Markdown.
 * Strips HTML/comments, images, non-GitHub links, and @mentions.
 */
export function sanitizeProse(s, maxLen = 1500) {
  let out = redactSecrets(s)
  out = out
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<\/?[a-z][^>]*>/gi, '')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]*)\]\((?!https:\/\/github\.com\/)[^)]*\)/g, '$1')
    .replace(/@(?=[A-Za-z0-9-])/g, '@\u200b')
  if (out.length > maxLen) out = `${out.slice(0, maxLen)}…`
  return out
}

/** Pick a fence long enough that suggestion body cannot close it early. */
export function fenceFor(body) {
  const longest = Math.max(
    2,
    ...(String(body).match(/`+/g) || []).map((m) => m.length),
  )
  return '`'.repeat(longest + 1)
}

export function escapePathForMarkdown(path) {
  return String(path || '')
    .replace(/[`<>\r\n]/g, "'")
    .slice(0, 200)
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
