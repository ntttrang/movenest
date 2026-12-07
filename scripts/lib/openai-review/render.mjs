import { formatUsd } from './pricing.mjs'
import { countBySeverity } from './self-check.mjs'
import { fingerprintMarker } from './diff-map.mjs'
import { redactSecrets } from './paths.mjs'

export const COMMENT_MARKER = '<!-- openai-ai-review -->'
export const COMMENT_MARKER_SUPERSEDED = '<!-- openai-ai-review-superseded -->'

const SEVERITY_BADGE = {
  critical: '🔴 critical',
  high: '🟠 high',
  medium: '🟡 medium',
  low: '🔵 low',
}

export function severityBadge(severity) {
  return SEVERITY_BADGE[String(severity || '').toLowerCase()] || String(severity || 'info')
}

/**
 * Inline review comment body for a finding.
 */
export function renderInlineComment({ finding, fingerprint }) {
  const badge = severityBadge(finding.severity)
  const lines = [
    fingerprintMarker(fingerprint),
    `**${badge}** — ${finding.title}`,
    '',
    finding.why || '',
    finding.evidence ? `\n_Evidence:_ ${finding.evidence}` : '',
  ]

  const suggestion = String(finding.suggestion || '').trim()
  if (suggestion) {
    lines.push('', '```suggestion', suggestion, '```')
  } else if (finding.suggested_fix) {
    lines.push('', `**Suggested fix:** ${finding.suggested_fix}`)
  }

  lines.push('', `_Confidence: ${finding.confidence || 'n/a'}_`)
  return redactSecrets(lines.filter((l) => l !== '').join('\n'))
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
    skippedDupes = [],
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

  const counts = countBySeverity([
    ...findings,
    ...outsideFindings.map((o) => o.finding || o),
  ])
  const actionable =
    counts.critical + counts.high + counts.medium + counts.low

  const walkRows =
    walkthrough.length === 0
      ? '| _(no files)_ | |'
      : walkthrough
          .map((w) => `| \`${w.path}\` | ${String(w.description || '').replace(/\|/g, '\\|')} |`)
          .join('\n')

  const outsideBlocks =
    outsideFindings.length === 0
      ? '_None._'
      : outsideFindings
          .map((o, i) => {
            const f = o.finding || o
            const loc = f.line ? `${f.file}:${f.line}` : f.file
            return [
              `${i + 1}. **[${f.severity}]** \`${loc}\` — ${f.title}`,
              `   - ${f.why}`,
              o.reason ? `   - _Not inlined:_ ${o.reason}` : '',
              fingerprintMarker(o.fingerprint || ''),
            ]
              .filter(Boolean)
              .join('\n')
          })
          .join('\n')

  const lines = [
    COMMENT_MARKER,
    previousHeadSha && previousHeadSha !== headSha
      ? `> Supersedes summary for \`${previousHeadSha.slice(0, 7)}\`.`
      : '',
    '## OpenAI PR review',
    '',
    summary || '(empty summary)',
    '',
    '### Walkthrough',
    '| File | Description |',
    '| --- | --- |',
    walkRows,
    '',
    '### Sequence / flow',
    sequenceNote || 'n/a',
    '',
    '### Plan conformance',
    planConformance || 'n/a',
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
    '',
    '---',
    `**Model:** \`${model}\` · **Head:** \`${headSha || 'unknown'}\`  `,
    `**Steps:** ${stepsUsed} · **Tool calls:** ${toolCalls}  `,
    `**Tokens:** in ${inputTokens ?? '?'} / out ${outputTokens ?? '?'} / total ${totalTokens ?? '?'} · **Est. cost:** ${formatUsd(estimatedCostUsd)}  `,
    `**Stop:** ${stoppedReason}${stoppedNote ? ` — ${stoppedNote}` : ''}  `,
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
  const cleaned = String(oldBody || '')
    .replace(COMMENT_MARKER, COMMENT_MARKER_SUPERSEDED)
    .replace(/^/m, '')
  return [
    COMMENT_MARKER_SUPERSEDED,
    `> **Superseded** by a newer OpenAI review (head \`${(headSha || '').slice(0, 7) || 'unknown'}\`). Left for history; not updated.`,
    '',
    cleaned.replace(COMMENT_MARKER_SUPERSEDED, '').trim(),
  ].join('\n')
}
