/**
 * Human labels for findings the expected-bug list did not name.
 * labels.jsonl lines: { "fingerprint": "ofp_…", "label": "tp-expected"|"tp-other"|"valid-nit"|"noise", "note"?: string }
 * The harness does not call a model. buildJudgePrompt() is what the owner can send
 * to a cheap model to pre-sort a batch before hand-labeling.
 */
import { existsSync, readFileSync } from 'node:fs'
import { findingFingerprint } from '../../scripts/lib/openai-review/diff-map.mjs'

export const LABEL_VALUES = new Set(['tp-expected', 'tp-other', 'valid-nit', 'noise'])

/**
 * @param {string} [file]
 * @returns {Array<{ fingerprint: string, label: string, note?: string }>}
 */
export function loadLabels(file) {
  if (!file || !existsSync(file)) return []
  const out = []
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const trimmed = line.trim()
    if (!trimmed) continue
    const row = JSON.parse(trimmed)
    const label = String(row.label || '')
    if (!row.fingerprint || !LABEL_VALUES.has(label)) {
      throw new Error(`invalid label row: ${trimmed.slice(0, 120)}`)
    }
    out.push({ fingerprint: String(row.fingerprint), label, note: row.note })
  }
  return out
}

/** @param {any} finding */
export function labelFingerprint(finding) {
  return findingFingerprint(finding)
}

/**
 * @param {any[]} findings
 * @param {Array<{ fingerprint: string, label: string }>} labels
 */
export function classifyFindings(findings, labels) {
  const byFp = new Map((labels || []).map((l) => [l.fingerprint, l.label]))
  const groups = {
    'tp-expected': [],
    'tp-other': [],
    'valid-nit': [],
    noise: [],
    unlabeled: [],
  }
  for (const finding of findings || []) {
    const fp = labelFingerprint(finding)
    const label = byFp.get(fp)
    if (label && groups[label]) groups[label].push(finding)
    else groups.unlabeled.push(finding)
  }
  return groups
}

/** Prompt text for an optional cheap pre-sort. Not called by the harness. */
export function buildJudgePrompt(finding) {
  const file = String(finding?.file || '')
  const line = String(finding?.line ?? '')
  const title = String(finding?.title || '').slice(0, 200)
  const why = String(finding?.why || '').slice(0, 800)
  return [
    'Classify this code-review finding. Reply with one label:',
    'tp-expected | tp-other | valid-nit | noise',
    'tp-expected: matches a known bug. tp-other: a different real bug.',
    'valid-nit: true but not worth an inline comment. noise: wrong or not actionable.',
    `file: ${file}:${line}`,
    `title: ${title}`,
    `why: ${why}`,
  ].join('\n')
}
