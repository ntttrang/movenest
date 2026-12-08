/**
 * Incremental re-review. Previous bot comments are classified from the current
 * file text. This module does not resolve review threads.
 */
import { execFileSync } from 'node:child_process'

export function classifyPriorFinding({ quote, fileText }) {
  const text = String(quote || '').replace(/\s+/g, ' ').trim()
  if (!text) return 'unknown'
  const file = String(fileText || '').replace(/\s+/g, ' ')
  return file.includes(text) ? 'still_present' : 'fixed'
}

export function quoteFromComment(body) {
  const match = /_Evidence:_\s*(.+)/.exec(String(body || ''))
  return match ? match[1].trim() : ''
}

export function isOurBotUser(user) {
  return user?.login === 'github-actions[bot]'
}

export function selectIncrementalFiles(prFiles, namesChangedSincePrevious) {
  const changed = new Set(namesChangedSincePrevious || [])
  return (prFiles || []).filter((file) => changed.has(file))
}

/**
 * Names changed between previousSha and HEAD. Returns null when the sha
 * cannot be read, so the caller can fall back to a full review.
 */
export function listChangedSince(root, previousSha) {
  if (!/^[0-9a-f]{7,40}$/i.test(String(previousSha || ''))) return null
  try {
    execFileSync('git', ['rev-parse', '--is-inside-work-tree'], {
      cwd: root,
      stdio: 'ignore',
      timeout: 5000,
    })
  } catch {
    return null
  }
  try {
    execFileSync('git', ['cat-file', '-e', `${previousSha}^{commit}`], {
      cwd: root,
      stdio: 'ignore',
      timeout: 5000,
    })
  } catch {
    try {
      execFileSync('git', ['fetch', '--depth=1', 'origin', previousSha], {
        cwd: root,
        stdio: 'ignore',
        timeout: 20000,
      })
    } catch {
      return null
    }
  }
  try {
    const out = execFileSync('git', ['diff', '--name-only', previousSha, 'HEAD'], {
      cwd: root,
      encoding: 'utf8',
      timeout: 15000,
    })
    return out
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
  } catch {
    return null
  }
}

export function classifyBotComments(comments, readFile) {
  const out = []
  for (const comment of comments || []) {
    if (!isOurBotUser(comment.user)) continue
    if (comment.in_reply_to_id) continue
    const file = String(comment.path || '')
    if (!file) continue
    let fileText = ''
    try {
      fileText = readFile(file) || ''
    } catch {
      fileText = ''
    }
    out.push({
      path: file,
      line: Number(comment.line || comment.original_line || 0),
      status: classifyPriorFinding({ quote: quoteFromComment(comment.body), fileText }),
    })
  }
  return out
}
