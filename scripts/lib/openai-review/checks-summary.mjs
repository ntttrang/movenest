import { existsSync, readFileSync, statSync } from 'node:fs'
import { redactSecrets } from './paths.mjs'

export const MAX_CHECKS_SUMMARY_CHARS = 6_000
const MAX_CHECKS_FILE_BYTES = 256 * 1024

/**
 * Render the JSON written by scripts/openai-review-checks.mjs as short plain text.
 * The input comes from a job that ran PR code, so it is untrusted: callers must fence it.
 * @param {any} data
 * @param {number} [maxChars]
 */
export function formatChecksSummary(data, maxChars = MAX_CHECKS_SUMMARY_CHARS) {
  if (!data || typeof data !== 'object' || !Array.isArray(data.checks)) {
    return { text: '', headline: '' }
  }
  const checks = data.checks.slice(0, 12)
  const headline = checks
    .map((c) => `${String(c.name ?? '?').slice(0, 40)}: ${String(c.status ?? '?').slice(0, 12)}`)
    .join(' · ')
  const blocks = checks.map((c) => {
    const tail = String(c.tail ?? '').trim()
    return [
      `## ${String(c.name ?? '?').slice(0, 60)} — ${String(c.status ?? '?').slice(0, 12)}${
        Number.isFinite(c.durationMs) ? ` (${Math.round(c.durationMs / 1000)}s)` : ''
      }`,
      c.command ? `command: ${String(c.command).slice(0, 200)}` : '',
      tail && c.status !== 'passed' ? tail : '',
    ]
      .filter(Boolean)
      .join('\n')
  })
  let text = redactSecrets([`Headline: ${headline}`, ...blocks].join('\n\n'))
  if (text.length > maxChars) text = `${text.slice(0, maxChars)}\n… truncated`
  return { text, headline: redactSecrets(headline).slice(0, 300) }
}

/**
 * @param {string|undefined} file
 * @returns {{ text: string, headline: string }}
 */
export function loadChecksSummary(file) {
  const empty = { text: '', headline: '' }
  try {
    if (!file || !existsSync(file) || statSync(file).size > MAX_CHECKS_FILE_BYTES) return empty
    return formatChecksSummary(JSON.parse(readFileSync(file, 'utf8')))
  } catch {
    return empty
  }
}
