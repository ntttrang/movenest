/**
 * Sourcery comments are untrusted hypotheses. A confirmed overlap is not
 * reposted unless this review adds a trigger or a caller the note did not have.
 */

export function parseSourceryComments(comments) {
  const out = []
  for (const comment of comments || []) {
    const login = String(comment?.user?.login || comment?.login || '')
    if (login && login !== 'sourcery-ai[bot]') continue
    if (!login && comment?.user) continue
    if (comment.in_reply_to_id || comment.in_reply_to) continue
    const path = String(comment.path || '').replace(/^\.\//, '')
    const line = Number(comment.line || comment.original_line || 0)
    if (!path || !Number.isFinite(line) || line < 1) continue
    out.push({
      path,
      line,
      body: String(comment.body || '').slice(0, 500),
    })
  }
  return out
}

export function sourceryCandidates(comments) {
  return parseSourceryComments(comments).map((comment) => ({
    severity: 'medium',
    file: comment.path,
    line: comment.line,
    title: comment.body.split('\n')[0].replace(/^[#*>\s]+/, '').slice(0, 160) || 'Sourcery note',
    draft: [
      `### 1. [medium] \`${comment.path}:${comment.line}\` — Sourcery hypothesis (untrusted)`,
      'Verify this independently. Do not copy the note into the finding text.',
      comment.body,
    ].join('\n'),
    sourcery: true,
  }))
}

function addsEvidence(finding) {
  if (finding.trigger && String(finding.trigger).trim()) return true
  return /\bcallers?\b|\bgrep\b|\bread_file\b/i.test(`${finding.why || ''}\n${finding.evidence || ''}`)
}

/**
 * @param {any[]} findings
 * @param {Array<{ path: string, line: number }>} notes already parsed
 */
export function suppressSourceryEcho(findings, notes) {
  const inline = []
  const echoed = []
  for (const finding of findings) {
    const hit = notes.find(
      (note) =>
        note.path === finding.file && Math.abs(Number(note.line) - Number(finding.line || 0)) <= 5,
    )
    if (hit && !addsEvidence(finding)) {
      echoed.push({
        ...finding,
        worthReason: 'confirmed a Sourcery note without new evidence',
      })
    } else {
      inline.push(finding)
    }
  }
  return { inline, echoed }
}
