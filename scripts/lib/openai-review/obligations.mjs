/**
 * Obligations the investigation must clear before it is allowed to stop,
 * while step and token budget remain. Fixture and generated paths are exempt.
 */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const SOURCE = /\.(tsx?|jsx?|mjs|cjs)$/
const TEST_FILE = /(^|\/)__tests__\/|\.(test|spec)\.[cm]?[jt]sx?$|evals\/ai-review\//
const EXEMPT =
  /(^|\/)evals\/ai-review\/(cases|dataset)\/|__fixtures__\/|(^|\/)fixtures\/|(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml)$|(^|\/)(dist|cdk\.out|coverage|node_modules)\//

const EXPORT_RE =
  /export\s+(?:async\s+)?(?:function|class|const|let|var|type|interface|enum)\s+([A-Za-z_$][\w$]*)/g

const MAX_EXPORTS_PER_FILE = 4
const MAX_OBLIGATIONS = 40

export function isExemptPath(file) {
  const path = String(file || '').replace(/^\.\//, '')
  if (!path || EXEMPT.test(path)) return true
  if (/\.(png|jpe?g|gif|webp|svg|wasm|task|mp4|lock)$/i.test(path)) return true
  return false
}

function riskFor(file) {
  const path = file.replace(/^\.\//, '')
  if (/(^|\/)backend\/src\/api\//.test(path) || /(^|\/)backend\/src\/.*routes/.test(path)) {
    return { kind: 'risk', topic: 'auth', detail: 'Lambda auth and ownership' }
  }
  if (/(^|\/)backend\/lib\//.test(path)) {
    return { kind: 'risk', topic: 'iam', detail: 'CDK IAM actions and resources' }
  }
  if (/(^|\/)\.github\/workflows\//.test(path)) {
    return { kind: 'risk', topic: 'workflow', detail: 'workflow triggers, secrets, and checkout ref' }
  }
  if (/(^|\/)web\/src\/(engine|motion|logic)\//.test(path)) {
    return { kind: 'risk', topic: 'engine', detail: 'mirroring, hysteresis, and off-by-one' }
  }
  if (/(^|\/)web\/src\/(ui|onboarding)\//.test(path) || /(^|\/)web\/src\/main\.ts$/.test(path)) {
    return { kind: 'risk', topic: 'lifecycle', detail: 'async lifecycle and UI state' }
  }
  return null
}

function exportsIn(text) {
  const names = []
  const seen = new Set()
  for (const match of String(text || '').matchAll(EXPORT_RE)) {
    const name = match[1]
    if (!name || seen.has(name) || name === 'default') continue
    seen.add(name)
    names.push(name)
    if (names.length >= MAX_EXPORTS_PER_FILE) break
  }
  return names
}

function fileText(root, file, patch) {
  if (root) {
    try {
      const abs = join(root, file)
      if (existsSync(abs)) return readFileSync(abs, 'utf8')
    } catch {
      // fall through to the patch
    }
  }
  return String(patch || '')
}

/**
 * @param {{ changedFiles?: string[], skippedFiles?: Array<{ file: string }>, patches?: Map<string, string>|Record<string, string>, root?: string }} opts
 */
export function buildObligations(opts = {}) {
  const skipped = new Set((opts.skippedFiles || []).map((s) => String(s.file).replace(/^\.\//, '')))
  const patches = opts.patches instanceof Map ? opts.patches : new Map(Object.entries(opts.patches || {}))
  /** @type {Array<{ id: string, kind: string, file: string, symbol?: string, detail: string }>} */
  const items = []
  const seen = new Set()
  const push = (item) => {
    if (items.length >= MAX_OBLIGATIONS || seen.has(item.id)) return
    seen.add(item.id)
    items.push(item)
  }

  for (const raw of opts.changedFiles || []) {
    const file = String(raw).replace(/^\.\//, '')
    if (!file || skipped.has(file) || isExemptPath(file)) continue
    if (!SOURCE.test(file) && !file.endsWith('.yml') && !file.endsWith('.yaml')) continue

    const risk = riskFor(file)
    if (risk) {
      push({
        id: `risk:${risk.topic}:${file}`,
        kind: 'risk',
        file,
        detail: risk.detail,
      })
    }
    if (!SOURCE.test(file)) continue

    if (!TEST_FILE.test(file)) {
      push({
        id: `test:${file}`,
        kind: 'test',
        file,
        detail: `open the test for ${file}`,
      })
    }
    const names = exportsIn(fileText(opts.root, file, patches.get(file)))
    for (const symbol of names) {
      push({
        id: `callers:${file}:${symbol}`,
        kind: 'callers',
        file,
        symbol,
        detail: `grep callers of ${symbol}`,
      })
    }
  }
  return items
}

function evidencePath(entry) {
  const args = entry?.args || {}
  return String(args.path || args.file || args.path_glob || '').replace(/^\.\//, '')
}

function isTestPath(path, sourceFile) {
  if (!TEST_FILE.test(path)) return false
  const base = sourceFile
    .split('/')
    .pop()
    .replace(/\.(tsx?|jsx?|mjs|cjs)$/, '')
  return path.includes(base)
}

/**
 * @param {ReturnType<typeof buildObligations>} obligations
 * @param {Array<{ tool: string, args?: Record<string, unknown>, output?: string, preview?: string }>} evidence
 */
export function evaluateObligations(obligations, evidence) {
  const list = obligations || []
  const ev = evidence || []
  const items = list.map((item) => ({ ...item, done: obligationDone(item, ev) }))
  const open = items.filter((item) => !item.done)
  return {
    items,
    total: items.length,
    open: open.length,
    satisfied: items.length - open.length,
    openItems: open,
  }
}

function grepScope(glob, file) {
  const scope = String(glob || '')
    .trim()
    .replace(/^\.\//, '')
    .replace(/\/\*\*$/, '')
    .replace(/\/\*$/, '')
    .replace(/\/$/, '')
  if (!scope || scope === '.' || scope === '**' || scope === '*') return 'wide'
  const singleFile = /[^/*]+\.[A-Za-z0-9]+$/.test(scope) && !/[*?]/.test(scope)
  if (singleFile) return scope === file || file.endsWith(`/${scope}`) ? 'self' : 'file'
  if (file === scope || file.startsWith(`${scope}/`)) return 'parent'
  const top = file.split('/')[0]
  if (scope === top || scope.startsWith(`${top}/`)) return 'parent'
  return 'other'
}

function callerGrepCounts(entry, item) {
  const symbol = item.symbol
  const pattern = String(entry.args?.pattern || '')
  if (!pattern.includes(symbol)) return false
  const output = String(entry.output ?? entry.preview ?? '')
  const sawOutput = entry.output != null || entry.preview != null
  const scope = grepScope(entry.args?.path_glob ?? entry.args?.path, item.file)
  if (scope === 'self') return false
  if (scope === 'wide' || scope === 'parent') return sawOutput
  if (scope === 'file' || scope === 'other') return output.includes(symbol)
  return false
}

function obligationDone(item, evidence) {
  if (item.kind === 'test') {
    return evidence.some((entry) => {
      if (entry.tool !== 'read_file' && entry.tool !== 'get_diff') return false
      return isTestPath(evidencePath(entry), item.file)
    })
  }
  if (item.kind === 'callers') {
    const symbol = item.symbol
    return evidence.some((entry) => {
      if (entry.tool === 'grep') return callerGrepCounts(entry, item)
      if (entry.tool === 'read_file') {
        const path = evidencePath(entry)
        if (!path || path === item.file) return false
        return String(entry.output || entry.preview || '').includes(symbol)
      }
      return false
    })
  }
  if (item.kind === 'risk') {
    return evidence.some((entry) => {
      const path = evidencePath(entry)
      if (entry.tool === 'read_file' && path === item.file) return true
      if (entry.tool === 'grep') {
        return path.includes(item.file) || String(entry.output || '').includes(item.file)
      }
      return false
    })
  }
  return false
}

export function formatObligationNudge(status) {
  const lines = (status.openItems || []).slice(0, 20).map((item) => `- ${item.detail} (${item.file})`)
  return [
    'Obligations still open. Do not finish yet. Clear each one with tools, then write the draft:',
    ...lines,
    'Fixture and generated paths are already exempt. A get_diff of the changed file does not clear a caller, test, or risk item.',
  ].join('\n')
}

/** One-line ledger for the summary details block. */
export function formatObligationLedger(status) {
  if (!status?.total) return ''
  return (status.items || [])
    .slice(0, 30)
    .map((item) => `${item.done ? '✅' : '⬜'} ${item.detail}`)
    .join(' · ')
}
