/**
 * Parse a unified diff patch into the set of valid RIGHT (new-file) line numbers
 * that GitHub will accept for inline review comments.
 *
 * @param {string} patch
 * @returns {{ lines: Set<number>, ranges: Array<{ start: number, end: number }>, rightText: Map<number, string> }}
 */
export function mapPatchRightLines(patch) {
  const lines = new Set()
  /** @type {Map<number, string>} */
  const rightText = new Map()
  const ranges = []
  if (!patch || typeof patch !== 'string') {
    return { lines, ranges, rightText }
  }

  let newLine = 0
  let inHunk = false

  for (const raw of patch.split('\n')) {
    const line = raw.endsWith('\r') ? raw.slice(0, -1) : raw
    const hunk = /^@@\s+-(\d+)(?:,(\d+))?\s+\+(\d+)(?:,(\d+))?\s+@@/.exec(line)
    if (hunk) {
      newLine = Number(hunk[3])
      inHunk = true
      continue
    }
    if (!inHunk) continue

    // GitHub files[].patch has no ---/+++ headers; added "++i" is serialized as "+++i".
    if (line.startsWith('+')) {
      lines.add(newLine)
      rightText.set(newLine, line.slice(1))
      newLine += 1
    } else if (line.startsWith('-') || line.startsWith('\\')) {
      // LEFT-only or "\ No newline at end of file"
    } else if (line.startsWith(' ')) {
      lines.add(newLine)
      rightText.set(newLine, line.slice(1))
      newLine += 1
    }
    // Ignore other lines (do not treat bare '' as context — avoids phantom trailing lines)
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

  return { lines, ranges, rightText }
}

/**
 * Build per-file RIGHT line maps from PR files payloads.
 * @param {Array<{ filename: string, patch?: string }>} files
 */
export function buildFileLineMaps(files) {
  /** @type {Map<string, ReturnType<typeof mapPatchRightLines> & { patch?: string }>} */
  const map = new Map()
  for (const file of files || []) {
    const parsed = mapPatchRightLines(file.patch || '')
    map.set(file.filename, { ...parsed, patch: file.patch })
  }
  return map
}

function fnv1a(raw) {
  let hash = 0x811c9dc5
  for (let i = 0; i < raw.length; i++) {
    hash ^= raw.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return `ofp_${(hash >>> 0).toString(16).padStart(8, '0')}`
}

/**
 * Stable-ish fingerprint: file + category + normalized anchored source text
 * (falls back to title slug when source text unavailable).
 */
export function findingFingerprint(finding, fileLineMaps) {
  const file = String(finding.file || '')
    .trim()
    .replace(/^\.\//, '')
  const category = String(finding.category || finding.title || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48)
  const line = Number(finding.line) || 0
  let source = ''
  const entry = fileLineMaps?.get(file)
  if (entry?.rightText?.has(line)) {
    source = String(entry.rightText.get(line))
      .toLowerCase()
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 160)
  } else {
    source = String(finding.title || '')
      .toLowerCase()
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 80)
  }
  return fnv1a(`${file}|${category}|${source}`)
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
 * @returns {{ ok: true, path: string, line: number, start_line?: number, side: 'RIGHT', rangeDropped?: boolean } | { ok: false, reason: string }}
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
  let rangeDropped = false
  const start = Number(finding.start_line)
  if (Number.isFinite(start) && start > 0) {
    if (start > line) {
      // Reversed range: publisher would ignore start_line; clear suggestion instead.
      rangeDropped = true
    } else if (start < line) {
      let okRange = true
      for (let n = start; n <= line; n++) {
        if (!entry.lines.has(n)) {
          okRange = false
          break
        }
      }
      if (okRange) start_line = start
      else rangeDropped = true
    }
  }

  /** @type {{ ok: true, path: string, line: number, start_line?: number, side: 'RIGHT', rangeDropped?: boolean }} */
  const out = { ok: true, path, line, side: 'RIGHT' }
  if (start_line) out.start_line = start_line
  if (rangeDropped) out.rangeDropped = true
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
    const fp = findingFingerprint(f, fileLineMaps)
    if (alreadyPosted?.has(fp)) {
      skippedDupes.push({ ...f, fingerprint: fp })
      continue
    }
    const anchor = anchorFinding(f, fileLineMaps)
    if (anchor.ok) {
      let finding = f
      if (anchor.rangeDropped) {
        finding = { ...f, suggestion: '', start_line: 0 }
      } else if (anchor.start_line && finding.suggestion) {
        const expectedLines = anchor.line - anchor.start_line + 1
        const suggestionLines = String(finding.suggestion).split('\n').length
        if (suggestionLines !== expectedLines) {
          finding = { ...finding, suggestion: '' }
        }
      }
      inline.push({ finding, anchor, fingerprint: fp })
    } else {
      outside.push({ finding: f, reason: anchor.reason, fingerprint: fp })
    }
  }
  return { inline, outside, skippedDupes }
}
