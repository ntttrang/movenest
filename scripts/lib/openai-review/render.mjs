import { formatUsd } from './pricing.mjs'
import { countBySeverity } from './self-check.mjs'
import { fingerprintMarker } from './diff-map.mjs'
import {
  redactSecrets,
  sanitizeProse,
  fenceFor,
  escapePathForMarkdown,
} from './paths.mjs'
import { formatObligationLedger } from './obligations.mjs'

export const COMMENT_MARKER = '<!-- openai-ai-review -->'
export const COMMENT_MARKER_SUPERSEDED = '<!-- openai-ai-review-superseded -->'
export const FAILURE_MARKER = '<!-- openai-ai-review-failed -->'

const SEVERITY_BADGE = {
  critical: 'critical',
  high: 'high',
  medium: 'medium',
  low: 'low',
}

export function severityBadge(severity) {
  return SEVERITY_BADGE[String(severity || '').toLowerCase()] || String(severity || 'info')
}

export function headMarker(headSha) {
  return `<!-- openai-ai-review head=${headSha || 'unknown'} -->`
}

export function extractHeadFromSummary(body) {
  const m = /<!--\s*openai-ai-review\s+head=([0-9a-f]{7,40}|unknown)\s*-->/i.exec(
    body || '',
  )
  return m?.[1]
}

/**
 * Head SHA from a successful summary posted by the Actions bot.
 * A failure summary and any other account's comment are not a review baseline.
 * @param {{ user?: { login?: string }, body?: string }} comment
 */
export function previousHeadFromComment(comment) {
  if (comment?.user?.login !== 'github-actions[bot]') return ''
  const body = String(comment?.body || '')
  if (!body.includes(COMMENT_MARKER) || body.includes(FAILURE_MARKER)) return ''
  if (/Review failed before publishing/i.test(body)) return ''
  const head = extractHeadFromSummary(body)
  if (!head || head === 'unknown') return ''
  return head
}

/**
 * Inline review comment body for a finding.
 */
export function renderInlineComment({ finding, fingerprint }) {
  const badge = severityBadge(finding.severity)
  const title = sanitizeProse(finding.title, 200)
  const why = sanitizeProse(finding.why, 1500)
  const trigger = finding.trigger ? sanitizeProse(finding.trigger, 400) : ''
  const evidence = finding.evidence
    ? sanitizeProse(finding.evidence, 800)
    : ''
  const lines = [
    fingerprintMarker(fingerprint),
    `**[${badge}]** — ${title}`,
    '',
    why,
    trigger ? `\n**Trigger:** ${trigger}` : '',
    evidence ? `\n_Evidence:_ ${evidence}` : '',
  ]

  // Preserve indentation: trim only to decide emptiness, not the rendered text.
  const rawSuggestion = String(finding.suggestion || '')
  if (rawSuggestion.trim()) {
    const redacted = redactSecrets(rawSuggestion)
    // If redaction or length caps would alter the one-click patch, fall back to prose.
    if (redacted !== rawSuggestion || rawSuggestion.length > 4000) {
      lines.push(
        '',
        `**Suggested fix:** ${sanitizeProse(rawSuggestion.trim(), 800)}`,
      )
    } else {
      const fence = fenceFor(rawSuggestion)
      lines.push('', `${fence}suggestion`, rawSuggestion, fence)
    }
  } else if (finding.suggested_fix) {
    lines.push(
      '',
      `**Suggested fix:** ${sanitizeProse(finding.suggested_fix, 800)}`,
    )
  }

  lines.push(
    '',
    `_Confidence: ${sanitizeProse(finding.confidence || 'n/a', 40)}_`,
  )
  return lines.filter((l) => l !== '').join('\n')
}

/**
 * Collapsed "How this review was done" block. Every string is sanitized and length-capped;
 * it lists paths and short reasons only (never file contents).
 */
export function renderHowThisReviewWasDone({
  stepsUsed,
  toolCalls,
  verifySteps,
  verifyToolCalls,
  coverage,
  hypotheses = [],
  evidence = [],
  verifyEvidence = [],
  reasoningSummaries = [],
  checksHeadline = '',
  obligations = null,
}) {
  const covered = coverage?.covered || []
  const missingDetail =
    coverage?.missingDetail || (coverage?.missing || []).map((file) => ({ file, reason: 'not inspected' }))
  const skipped = coverage?.skipped || []
  const changedCount = covered.length + missingDetail.length + skipped.length
  const covLine = [
    ...covered.map((f) => `✅ \`${escapePathForMarkdown(f)}\``),
    ...missingDetail.map(
      (m) => `⚠️ \`${escapePathForMarkdown(m.file)}\` (not inspected: ${sanitizeProse(m.reason, 60)})`,
    ),
    ...skipped.map(
      (s) => `⏭️ \`${escapePathForMarkdown(s.file)}\` (skipped: ${sanitizeProse(s.reason, 60)})`,
    ),
  ]
    .slice(0, 60)
    .join(' · ')

  const mark = (status) =>
    status === 'confirmed' ? '✅ confirmed' : status === 'refuted' ? '❌ rejected' : '❔ inconclusive'
  const hypLines = (hypotheses || []).slice(0, 20).map((h) => {
    const status = String(h.status || '').toLowerCase()
    const reason = h.evidence ? ` — ${sanitizeProse(oneLine(h.evidence), 140)}` : ''
    return `${mark(status)} ${sanitizeProse(h.id || 'H?', 20)}: ${sanitizeProse(oneLine(h.claim), 160)}${reason}`
  })

  const traceOf = (list, limit, prefix = '') =>
    (list || []).slice(0, limit).map((e) => {
      const args = e.args || {}
      const target = args.path || args.file || args.path_glob || args.pattern || ''
      return `${prefix}${sanitizeProse(e.tool, 40)}(${sanitizeProse(oneLine(String(target)), 80)})`
    })
  const trace = [...traceOf(evidence, 25), ...traceOf(verifyEvidence, 10, 'verify:')]

  const reasonText = sanitizeProse((reasoningSummaries || []).join(' ').trim(), 1200)
  const obligationLine = sanitizeProse(formatObligationLedger(obligations), 1500)

  if (!covLine && !hypLines.length && !trace.length && !reasonText && !checksHeadline && !obligationLine) return ''

  const verifyBit =
    verifySteps != null ? ` · verifier ${verifySteps} steps/${verifyToolCalls ?? 0} tool calls` : ''
  return [
    `<details><summary>How this review was done (${stepsUsed ?? '?'} steps · ${toolCalls ?? '?'} tool calls${verifyBit} · ${covered.length}/${changedCount || '?'} changed files inspected)</summary>`,
    '',
    covLine ? `**Coverage:** ${covLine}` : '',
    obligationLine ? `**Obligations:** ${obligationLine}` : '',
    hypLines.length ? `**Suspicions:**\n${hypLines.map((l) => `- ${l}`).join('\n')}` : '',
    trace.length ? `**Tool trace:** ${trace.join(' → ')}` : '',
    checksHeadline ? `**CI evidence (untrusted):** ${sanitizeProse(oneLine(checksHeadline), 300)}` : '',
    reasonText ? `**Reasoning summary (truncated):** ${reasonText}` : '',
    '',
    '</details>',
  ]
    .filter(Boolean)
    .join('\n')
}

function oneLine(s) {
  return String(s ?? '').replace(/\s+/g, ' ').trim()
}

/**
 * Top-level walkthrough / summary comment (upserted).
 */
export function renderSummaryComment(opts) {
  const {
    model,
    headSha,
    previousHeadSha,
    summary,
    walkthrough = [],
    sequenceNote,
    planConformance,
    findings = [],
    outsideFindings = [],
    relatedFindings = [],
    skippedDupes = [],
    droppedFindings = [],
    confirmedUngrounded = [],
    worthALook = [],
    priorFindings = [],
    incrementalNote = '',
    coverage,
    hypotheses = [],
    evidence = [],
    verifyEvidence = [],
    reasoningSummaries = [],
    reasoningEffort,
    verifySteps,
    verifyToolCalls,
    checksHeadline = '',
    obligations = null,
    withheldFiles = [],
    stoppedReason,
    stoppedNote,
    stepsUsed,
    toolCalls,
    inputTokens,
    outputTokens,
    totalTokens,
    estimatedCostUsd,
    truncatedDiff,
    inlinePosted = 0,
  } = opts

  // outsideFindings are findings that could not be anchored inline; they are already in `findings`.
  const counts = countBySeverity(findings)
  const actionable =
    counts.critical + counts.high + counts.medium + counts.low

  const walkRows =
    walkthrough.length === 0
      ? '| _(no files)_ | |'
      : walkthrough
          .map((w) => {
            const path = escapePathForMarkdown(w.path)
            const desc = sanitizeProse(w.description, 200).replace(/\|/g, '\\|')
            return `| \`${path}\` | ${desc} |`
          })
          .join('\n')

  // Outside findings: do NOT embed openai-finding markers (avoids flip-flop dedupe).
  const outsideBlocks =
    outsideFindings.length === 0
      ? '_None._'
      : outsideFindings
          .map((o, i) => {
            const f = o.finding || o
            const loc = f.line
              ? `${escapePathForMarkdown(f.file)}:${f.line}`
              : escapePathForMarkdown(f.file)
            return [
              `${i + 1}. **[${sanitizeProse(f.severity, 20)}]** \`${loc}\` — ${sanitizeProse(f.title, 200)}`,
              `   - ${sanitizeProse(f.why, 800)}`,
              o.reason ? `   - _Not inlined:_ ${sanitizeProse(o.reason, 200)}` : '',
            ]
              .filter(Boolean)
              .join('\n')
          })
          .join('\n')

  const relatedBlocks =
    relatedFindings.length === 0
      ? ''
      : [
          '### Related code (not in this PR)',
          ...relatedFindings.slice(0, 10).map((f, i) => {
            const loc = f.line
              ? `${escapePathForMarkdown(f.file)}:${f.line}`
              : escapePathForMarkdown(f.file)
            return `${i + 1}. **[${sanitizeProse(f.severity, 20)}]** \`${loc}\` — ${sanitizeProse(f.title, 200)}`
          }),
        ].join('\n')

  const ungrounded = (confirmedUngrounded.length ? confirmedUngrounded : droppedFindings.filter((f) => f.confirmedUngrounded)).slice(0, 15)
  const otherDropped = droppedFindings.filter((f) => !f.confirmedUngrounded)
  const priorBlock =
    priorFindings.length === 0
      ? ''
      : [
          '### Previous inline comments',
          incrementalNote,
          'Threads are left open. This list says whether the quoted evidence is still in the file.',
          ...priorFindings.slice(0, 20).map((item) => {
            const label = item.status === 'still_present' ? 'still present' : item.status === 'fixed' ? 'fixed' : 'unknown'
            return `- \`${escapePathForMarkdown(item.path)}${item.line ? `:${item.line}` : ''}\` ${label}`
          }),
        ]
          .filter(Boolean)
          .join('\n')

  const worthBlock =
    worthALook.length === 0
      ? ''
      : [
          '### Worth a look',
          'Not posted inline. Each item failed a criterion, sat under the inline floor, or was past the candidate cap.',
          ...worthALook.slice(0, 12).map((f) => {
            const loc = f.file ? `\`${escapePathForMarkdown(f.file)}${f.line ? `:${f.line}` : ''}\`` : ''
            return `- ${loc} ${sanitizeProse(f.title || '(untitled)', 160)} — _${sanitizeProse(f.worthReason || 'not inlined', 140)}_`
          }),
        ].join('\n')

  const ungroundedBlock =
    ungrounded.length === 0
      ? ''
      : [
          '### Confirmed but ungrounded',
          'The verifier confirmed these, and the mechanical quote check rejected them. They are not inline comments.',
          ...ungrounded.map((f) => {
            const title = sanitizeProse(f.title || '(untitled)', 160)
            const loc = f.file ? `\`${escapePathForMarkdown(f.file)}${f.line ? `:${f.line}` : ''}\`` : ''
            return `- ${loc} ${title} — _${sanitizeProse(f.dropReason || 'ungrounded', 120)}_`
          }),
        ].join('\n')

  const droppedBlock =
    otherDropped.length === 0
      ? ''
      : [
          `<details><summary>${otherDropped.length} draft finding(s) dropped by self-check</summary>`,
          '',
          ...otherDropped.slice(0, 15).map((f) => {
            const title = sanitizeProse(f.title || '(untitled)', 160)
            const reason = sanitizeProse(f.dropReason || 'filtered', 120)
            return `- ${title} — _${reason}_`
          }),
          '',
          '</details>',
        ].join('\n')

  const how = renderHowThisReviewWasDone({
    stepsUsed,
    toolCalls,
    verifySteps,
    verifyToolCalls,
    coverage,
    hypotheses,
    evidence,
    verifyEvidence,
    reasoningSummaries,
    checksHeadline,
    obligations,
  })

  const lines = [
    COMMENT_MARKER,
    headMarker(headSha),
    previousHeadSha && previousHeadSha !== headSha
      ? `> Supersedes summary for \`${previousHeadSha.slice(0, 7)}\`.`
      : '',
    '## OpenAI PR review',
    '',
    sanitizeProse(summary || '(empty summary)', 2000),
    '',
    '### Walkthrough',
    '| File | Description |',
    '| --- | --- |',
    walkRows,
    '',
    '### Sequence / flow',
    sanitizeProse(sequenceNote || 'n/a', 800),
    '',
    '### Plan conformance',
    sanitizeProse(planConformance || 'n/a', 800),
    '',
    '### Actionable findings',
    `**${actionable}** total — critical ${counts.critical}, high ${counts.high}, medium ${counts.medium}, low ${counts.low}  `,
    `Inline comments posted this run: **${inlinePosted}**  `,
    skippedDupes.length
      ? `Skipped as already posted: **${skippedDupes.length}**`
      : '',
    '',
    '### Outside diff range',
    outsideBlocks,
    withheldFiles.length
      ? `\n> Secret-like files changed (content withheld from the model, so not reviewed): ${withheldFiles
          .slice(0, 10)
          .map((f) => `\`${escapePathForMarkdown(f)}\``)
          .join(', ')}. Check they hold no real secrets.`
      : '',
    relatedBlocks,
    ungroundedBlock,
    worthBlock,
    priorBlock,
    droppedBlock,
    how,
    '',
    '---',
    `**Model:** \`${sanitizeProse(model, 80)}\`${reasoningEffort ? ` (effort \`${sanitizeProse(reasoningEffort, 20)}\`)` : ''} · **Head:** \`${headSha || 'unknown'}\`  `,
    `**Steps:** ${stepsUsed} · **Tool calls:** ${toolCalls}${verifySteps != null ? ` · **Verifier:** ${verifySteps} steps / ${verifyToolCalls ?? 0} tool calls` : ''}  `,
    `**Tokens:** in ${inputTokens ?? '?'} / out ${outputTokens ?? '?'} / total ${totalTokens ?? '?'} · **Est. cost:** ${formatUsd(estimatedCostUsd)}  `,
    `**Stop:** ${sanitizeProse(stoppedReason, 40)}${stoppedNote ? ` — ${sanitizeProse(stoppedNote, 200)}` : ''}  `,
    truncatedDiff ? '_Diff map truncated; tools still inspected files._' : '',
    '',
    '_Second opinion alongside CodeRabbit. Findings are model-generated; maintainers should verify._  ',
    '_Re-run: `/ai-review` (owner) or Actions → **OpenAI PR review**._',
  ]

  return redactSecrets(lines.filter((l) => l !== '').join('\n'))
}

/** @deprecated use renderSummaryComment */
export function renderReviewComment(opts) {
  return renderSummaryComment(opts)
}

export function renderSupersededBanner(oldBody, headSha) {
  const cleaned = String(oldBody || '').replace(COMMENT_MARKER, COMMENT_MARKER_SUPERSEDED)
  return [
    COMMENT_MARKER_SUPERSEDED,
    `> **Superseded** by a newer OpenAI review (head \`${(headSha || '').slice(0, 7) || 'unknown'}\`). Left for history; not updated.`,
    '',
    cleaned.replace(COMMENT_MARKER_SUPERSEDED, '').trim(),
  ].join('\n')
}

/** Short summary when the review fails after the PR was loaded. */
export function renderFailureComment({ model, headSha, error }) {
  return redactSecrets(
    [
      FAILURE_MARKER,
      '## OpenAI PR review',
      '',
      `Review failed before publishing findings: ${sanitizeProse(error, 500)}`,
      '',
      '---',
      `**Model:** \`${sanitizeProse(model, 80)}\` · **Head:** \`${headSha || 'unknown'}\`  `,
      '_No findings published this run. Re-run: `/ai-review` (owner) or Actions → **OpenAI PR review**._',
    ].join('\n'),
  )
}
