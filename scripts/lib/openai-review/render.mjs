import { formatUsd } from './pricing.mjs'

export const COMMENT_MARKER = '<!-- openai-ai-review -->'

/**
 * @param {object} opts
 */
export function renderReviewComment(opts) {
  const {
    model,
    headSha,
    summary,
    findings,
    planConformance,
    stoppedReason,
    stoppedNote,
    stepsUsed,
    toolCalls,
    inputTokens,
    outputTokens,
    totalTokens,
    estimatedCostUsd,
    truncatedDiff,
  } = opts

  const findingBlocks =
    findings.length === 0
      ? '_No findings met the confidence threshold after self-check._'
      : findings
          .map((f, i) => {
            const loc = f.line ? `${f.file}:${f.line}` : f.file
            return [
              `### ${i + 1}. [${f.severity}] \`${loc}\` — ${f.title}`,
              `- **Confidence:** ${f.confidence}`,
              `- ${f.why}`,
              `- **Evidence:** ${f.evidence}`,
              `- **Suggested fix:** ${f.suggested_fix}`,
            ].join('\n')
          })
          .join('\n\n')

  const lines = [
    COMMENT_MARKER,
    '## OpenAI PR review (agentic)',
    '',
    `**Model:** \`${model}\`  `,
    `**Head:** \`${headSha || 'unknown'}\`  `,
    `**Steps:** ${stepsUsed} · **Tool calls:** ${toolCalls}  `,
    `**Tokens:** in ${inputTokens ?? '?'} / out ${outputTokens ?? '?'} / total ${totalTokens ?? '?'} · **Est. cost:** ${formatUsd(estimatedCostUsd)}  `,
    `**Stop:** ${stoppedReason}${stoppedNote ? ` — ${stoppedNote}` : ''}  `,
    truncatedDiff
      ? '**Note:** Initial diff map was truncated; use tools for full file context.'
      : '',
    '',
    '### Summary',
    summary || '(empty)',
    '',
    '### Findings (prioritized)',
    findingBlocks,
    '',
    '### Plan conformance',
    planConformance || 'n/a',
    '',
    '---',
    '_Second opinion alongside CodeRabbit. Findings are model-generated; maintainers should verify._  ',
    '_Re-run: comment `/ai-review` (owner) or Actions → **OpenAI PR review** → Run workflow._  ',
    '_This comment is replaced on each new review instead of stacking._',
  ]

  return lines.filter((l) => l !== '').join('\n')
}
