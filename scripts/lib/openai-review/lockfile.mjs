/**
 * Deterministic summary of lockfile patches. Lockfile diffs are huge and not worth model
 * tokens, but supply-chain changes (new packages, resolved hosts) must stay visible.
 */

const LOCKFILE_REGEXES = [
  /(^|\/)package-lock\.json$/i,
  /(^|\/)npm-shrinkwrap\.json$/i,
  /(^|\/)yarn\.lock$/i,
  /(^|\/)pnpm-lock\.yaml$/i,
]

const TRUSTED_REGISTRY_HOSTS = new Set([
  'registry.npmjs.org',
  'registry.yarnpkg.com',
])

export function isLockfilePath(path) {
  return LOCKFILE_REGEXES.some((re) => re.test(String(path ?? '')))
}

function packageNameFromKey(key) {
  const idx = key.lastIndexOf('node_modules/')
  return idx === -1 ? key : key.slice(idx + 'node_modules/'.length)
}

/**
 * @param {string} path
 * @param {string|undefined} patch GitHub files[].patch (may be absent for huge lockfiles)
 * @param {{ additions?: number, deletions?: number }} [stat]
 * @returns {string}
 */
export function summarizeLockfilePatch(path, patch, stat = {}) {
  const head = `Lockfile ${path}: +${stat.additions ?? '?'}/-${stat.deletions ?? '?'} lines (full patch omitted from the diff map; summarized below).`
  if (!patch) return `${head}\nNo textual patch available (GitHub omitted it), so only the line stat is known.`

  const added = new Map()
  const removed = new Map()
  const hosts = new Map()
  let pendingAdded = null
  let pendingRemoved = null

  for (const raw of String(patch).split('\n')) {
    if (raw.startsWith('+') || raw.startsWith('-')) {
      const isAdd = raw.startsWith('+')
      const line = raw.slice(1)
      const keyMatch = /^\s*"((?:[^"]*node_modules\/)[^"]+)"\s*:\s*\{/.exec(line)
      if (keyMatch) {
        const name = packageNameFromKey(keyMatch[1])
        const target = isAdd ? added : removed
        target.set(name, '')
        if (isAdd) pendingAdded = name
        else pendingRemoved = name
        continue
      }
      const verMatch = /^\s*"version"\s*:\s*"([^"]+)"/.exec(line)
      if (verMatch) {
        if (isAdd && pendingAdded && !added.get(pendingAdded)) added.set(pendingAdded, verMatch[1])
        if (!isAdd && pendingRemoved && !removed.get(pendingRemoved)) removed.set(pendingRemoved, verMatch[1])
      }
      if (isAdd) {
        for (const url of line.match(/https?:\/\/[^\s"')]+/g) || []) {
          try {
            const host = new URL(url).hostname
            hosts.set(host, (hosts.get(host) || 0) + 1)
          } catch {
            // ignore malformed URLs
          }
        }
      }
    }
  }

  const newPkgs = [...added.keys()].filter((n) => !removed.has(n))
  const droppedPkgs = [...removed.keys()].filter((n) => !added.has(n))
  const bumped = [...added.keys()].filter((n) => removed.has(n) && added.get(n) !== removed.get(n))
  const fmt = (names, versions) =>
    names
      .slice(0, 20)
      .map((n) => (versions.get(n) ? `${n}@${versions.get(n)}` : n))
      .join(', ') + (names.length > 20 ? `, … (+${names.length - 20} more)` : '')

  const unexpectedHosts = [...hosts.keys()].filter((h) => !TRUSTED_REGISTRY_HOSTS.has(h))
  const lines = [head]
  lines.push(`Packages added (${newPkgs.length}): ${newPkgs.length ? fmt(newPkgs, added) : 'none'}`)
  lines.push(`Packages removed (${droppedPkgs.length}): ${droppedPkgs.length ? fmt(droppedPkgs, removed) : 'none'}`)
  lines.push(
    `Packages with version changes (${bumped.length}): ${
      bumped.length ? bumped.slice(0, 20).map((n) => `${n} ${removed.get(n)} -> ${added.get(n)}`).join(', ') : 'none'
    }`,
  )
  lines.push(
    `Hosts on added lines: ${hosts.size ? [...hosts.keys()].join(', ') : 'none'}${
      unexpectedHosts.length
        ? `\nUNEXPECTED non-registry hosts on added lines (possible supply-chain change): ${unexpectedHosts.join(', ')}`
        : ''
    }`,
  )
  return lines.join('\n')
}
