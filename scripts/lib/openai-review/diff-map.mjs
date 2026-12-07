/**
 * Parse a unified diff patch into the set of valid RIGHT (new-file) line numbers
 * that GitHub will accept for inline review comments.
 *
 * @param {string} patch
 * @returns {{ lines: Set<number>, ranges: Array<{ start: number, end: number }> }}
 */
export function mapPatchRightLines(patch) {
  const lines = new Set()
  const ranges = []
  if (!patch || typeof patch !== 'string') {
    return { lines, ranges }
  }

  let newLine = 0
  let hunkStart = null

  for (const raw of patch.split('\n')) {
    const line = raw.endsWith('\r') ? raw.slice(0, -1) : raw
    const hunk = /^@@\s+-(\d+)(?:,(\d+))?\s+\+(\d+)(?:,(\d+))?\s+@@/.exec(line)
    if (hunk) {
      if (hunkStart != null && lines.size) {
        // close previous logical range tracking opportunistically
      }
      newLine = Number(hunk[3])
      hunkStart = newLine
      continue
    }
    if (!newLine && !hunkStart) continue

    if (line.startsWith('+') && !line.startsWith('+++')) {
      // Added line on the new file (RIGHT)
      lines.add(newLine)
      newLine += 1
    } else if (line.startsWith('-') && !line.startsWith('---')) {
      // Deleted line — LEFT only; does not advance new-file cursor
    } else if (line.startsWith('\\')) {
      // "\ No newline at end of file"
    } else if (line.startsWith(' ') || line === '') {
      // Context line present on RIGHT (and LEFT)
      lines.add(newLine)
      newLine += 1
    }
  }

  const sorted = [...lines].sort((a, b) => a - b)
  let rangeStart = null
  let prev = null
  for (const n of sorted) {
    if (rangeStart == null) {
      rangeStart = n
      prev = n
      continue
    }
    if (n === prev + 1) {
      prev = n
      continue
    }
    ranges.push({ start: rangeStart, end: prev })
    rangeStart = n
    prev = n
  }
  if (rangeStart != null) ranges.push({ start: rangeStart, end: prev })

  return { lines, ranges }
}

/**
 * Build per-file RIGHT line maps from PR files payloads.
 * @param {Array<{ filename: string, patch?: string }>} files
 */
export function buildFileLineMaps(files) {
  /** @type {Map<string, { lines: Set<number>, ranges: Array<{start:number,end:number}>, patch?: string }>} */
  const map = new Map()
  for (const file of files || []) {
    const parsed = mapPatchRightLines(file.patch || '')
    map.set(file.filename, { ...parsed, patch: file.patch })
  }
  return map
}

/**
 * Stable fingerprint for a finding (used in hidden markers to skip duplicates).
 * @param {{ file: string, line?: number, title?: string, severity?: string }} finding
 */
export function findingFingerprint(finding) {
  const file = String(finding.file || '')
    .trim()
    .replace(/^\.\//, '')
  const line = Number(finding.line) || 0
  const title = String(finding.title || '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120)
  const severity = String(finding.severity || '').toLowerCase()
  const raw = `${file}|${line}|${severity}|${title}`
  // FNV-1a 32-bit for short stable id (no crypto dependency)
  let hash = 0x811c9dc5
  for (let i = 0; i < raw.length; i++) {
    hash ^= raw.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return `ofp_${(hash >>> 0).toString(16).padStart(8, '0')}`
}

export function fingerprintMarker(fp) {
  return `<!-- openai-finding:${fp} -->`
}

export function extractFingerprintsFromText(text) {
  const set = new Set()
  if (!text) return set
  const re = /<!--\s*openai-finding:([a-z0-9_]+)\s*-->/gi
  let m
  while ((m = re.exec(text))) set.add(m[1])
  return set
}

/**
 * Decide whether a finding can be anchored as an inline RIGHT-side comment.
 * @returns {{ ok: true, path: string, line: number, start_line?: number, side: 'RIGHT' } | { ok: false, reason: string }}
 */
export function anchorFinding(finding, fileLineMaps) {
  const path = String(finding.file || '')
    .trim()
    .replace(/^\.\//, '')
  if (!path) return { ok: false, reason: 'missing path' }

  const entry = fileLineMaps.get(path)
  if (!entry || !entry.lines.size) {
    return { ok: false, reason: 'file not in diff or no textual patch' }
  }

  const line = Number(finding.line)
  if (!Number.isFinite(line) || line <= 0) {
    return { ok: false, reason: 'missing line' }
  }

  if (!entry.lines.has(line)) {
    return { ok: false, reason: 'line not in diff hunk (RIGHT)' }
  }

  let start_line
  const start = Number(finding.start_line)
  if (Number.isFinite(start) && start > 0 && start < line) {
    let okRange = true
    for (let n = start; n <= line; n++) {
      if (!entry.lines.has(n)) {
        okRange = false
        break
      }
    }
    if (okRange) start_line = start
  }

  /** @type {{ ok: true, path: string, line: number, start_line?: number, side: 'RIGHT' }} */
  const out = { ok: true, path, line, side: 'RIGHT' }
  if (start_line) out.start_line = start_line
  return out
}

/**
 * Split findings into inline-anchorable vs outside-diff.
 */
export function partitionFindingsForPublish(findings, fileLineMaps, alreadyPosted) {
  const inline = []
  const outside = []
  const skippedDupes = []

  for (const f of findings || []) {
    const fp = findingFingerprint(f)
    if (alreadyPosted?.has(fp)) {
      skippedDupes.push({ ...f, fingerprint: fp })
      continue
    }
    const anchor = anchorFinding(f, fileLineMaps)
    if (anchor.ok) {
      inline.push({ finding: f, anchor, fingerprint: fp })
    } else {
      outside.push({ finding: f, reason: anchor.reason, fingerprint: fp })
    }
  }
  return { inline, outside, skippedDupes }
}
