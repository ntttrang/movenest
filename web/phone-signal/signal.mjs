/**
 * In-memory Phone Cam signaling for the laptop. Same shape as the AWS
 * `/pair` routes (6-digit code, one offer, one answer, 10-minute TTL).
 * Video is not handled here. This module is dev-server only.
 */
import { networkInterfaces } from 'node:os'
import { randomInt, randomUUID } from 'node:crypto'

/** Matches `PAIR_TTL_MS` in web/src/phone/qr.ts. */
export const PAIR_TTL_MS = 10 * 60 * 1000
/** A laptop demo only needs a handful of live codes. Creating another drops the oldest. */
export const PAIR_CAP = 8
/** Unknown-code probes. The phone polls a real code and does not spend this budget. */
export const MISS_LIMIT = 8
export const MISS_WINDOW_MS = 10_000
const SDP_MAX = 20_000
const BODY_MAX = 32_000

export function createPairStore() {
  return { pairs: new Map(), misses: [] }
}

export function lanIpv4List(interfaces = networkInterfaces()) {
  const rows = []
  const seen = new Set()
  for (const [name, list] of Object.entries(interfaces ?? {})) {
    for (const net of list ?? []) {
      const family = net.family
      if (family !== 'IPv4' && family !== 4) continue
      if (net.internal) continue
      if (isLinkLocal(net.address) || seen.has(net.address)) continue
      seen.add(net.address)
      rows.push({ name, address: net.address })
    }
  }
  rows.sort((a, b) => rankAddress(a) - rankAddress(b) || a.address.localeCompare(b.address))
  return rows.map((row) => row.address)
}

export function lanIpv4(interfaces = networkInterfaces()) {
  return lanIpv4List(interfaces)[0] ?? null
}

/**
 * Origin to put in the QR. A page opened on localhost still points the phone
 * at the LAN address so the handset can open it.
 */
export function publicOrigin({ host = '', encrypted = false, interfaces, advertiseLan = false } = {}) {
  const proto = encrypted ? 'https' : 'http'
  const { hostname, port } = splitHost(host || 'localhost')
  const loopback = hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1'
  // Only a server bound on all interfaces should put a LAN address in the QR.
  const chosen = loopback && advertiseLan ? (lanIpv4(interfaces) ?? hostname) : hostname
  const portPart = port ? `:${port}` : ''
  return `${proto}://${chosen}${portPart}`
}

/**
 * @param {{ pairs: Map<string, object> }} store
 * @param {{ method?: string, path?: string, bodyText?: string, host?: string, encrypted?: boolean, nowMs: number, interfaces?: object }} req
 */
export function handlePair(store, req) {
  const method = req.method ?? 'GET'
  const path = String(req.path ?? '').split('?')[0]
  const nowMs = req.nowMs
  if (method === 'GET' && path === '/local-pair-origin') {
    return json(200, { origin: originFor(req) })
  }
  if (method === 'POST' && path === '/pair') {
    return createPair(store, req)
  }
  const match = path.match(/^\/pair\/(\d{6})\/(offer|answer)$/)
  if (!match) return json(404, { error: 'pair_not_found' })
  const code = match[1]
  const side = match[2]
  if (method === 'GET') return readSide(store, code, side, nowMs)
  if (method === 'POST') return writeSide(store, code, side, req.bodyText ?? '', nowMs)
  return json(404, { error: 'pair_not_found' })
}

/** Connect-style middleware. One store per call. LAN rewrite stays off until the listen address is open. */
export function phoneSignalMiddleware(interfaces) {
  const store = createPairStore()
  let advertiseLan = false
  function pairMiddleware(req, res, next) {
    const path = String(req.url ?? '').split('?')[0]
    const tracked = path === '/pair' || path === '/local-pair-origin' || /^\/pair\/\d{6}\/(offer|answer)$/.test(path)
    if (!tracked) {
      next()
      return
    }
    const finish = (raw) => {
      const result = handlePair(store, {
        method: req.method,
        path,
        bodyText: raw,
        host: requestHost(req),
        encrypted: Boolean(req.socket?.encrypted),
        nowMs: Date.now(),
        interfaces,
        advertiseLan,
      })
      send(res, result)
    }
    if (req.method === 'GET' || req.method === 'HEAD') {
      finish('')
      return
    }
    readBody(req, (err, raw) => {
      if (err) {
        send(res, json(400, { error: 'bad_request' }))
        return
      }
      finish(raw)
    })
  }
  pairMiddleware.setAdvertiseLan = (on) => {
    advertiseLan = Boolean(on)
  }
  return pairMiddleware
}

function originFor(req) {
  return publicOrigin({
    host: req.host,
    encrypted: req.encrypted,
    interfaces: req.interfaces,
    advertiseLan: req.advertiseLan === true,
  })
}

function createPair(store, req) {
  const nowMs = req.nowMs
  for (const [code, pair] of store.pairs) {
    if (nowMs >= pair.expiresAtMs) store.pairs.delete(code)
  }
  while (store.pairs.size >= PAIR_CAP) {
    let oldestCode = ''
    let oldestAt = Infinity
    for (const [code, pair] of store.pairs) {
      if (pair.createdAtMs < oldestAt) {
        oldestAt = pair.createdAtMs
        oldestCode = code
      }
    }
    if (!oldestCode) break
    store.pairs.delete(oldestCode)
  }
  let code = ''
  for (let attempt = 0; attempt < 8; attempt++) {
    const next = randomInt(0, 1_000_000).toString().padStart(6, '0')
    if (!store.pairs.has(next)) {
      code = next
      break
    }
  }
  if (!code) return json(503, { error: 'pair_code_exhausted' })
  const pairId = `local-${randomUUID()}`
  store.pairs.set(code, {
    pairId,
    createdAtMs: nowMs,
    expiresAtMs: nowMs + PAIR_TTL_MS,
    offer: null,
    answer: null,
  })
  return json(201, {
    code,
    pairId,
    origin: originFor(req),
  })
}

function readSide(store, code, side, nowMs) {
  const loaded = loadPair(store, code, nowMs)
  if (typeof loaded === 'string') return pairFailure(loaded)
  const value = loaded[side]
  return json(200, { sdp: typeof value === 'string' ? value : null })
}

function writeSide(store, code, side, bodyText, nowMs) {
  const parsed = parseSdp(bodyText)
  if (parsed.error) return json(400, { error: 'bad_request' })
  const loaded = loadPair(store, code, nowMs)
  if (typeof loaded === 'string') return pairFailure(loaded)
  if (side === 'offer') {
    if (loaded.offer || loaded.answer) return json(409, { error: 'pair_used' })
    loaded.offer = parsed.sdp
    return json(200, { ok: true })
  }
  if (!loaded.offer) return json(409, { error: 'offer_missing' })
  if (loaded.answer) return json(409, { error: 'pair_used' })
  loaded.answer = parsed.sdp
  return json(200, { ok: true })
}

function loadPair(store, code, nowMs) {
  const pair = store.pairs.get(code)
  if (!pair || nowMs >= pair.expiresAtMs) {
    if (pair) store.pairs.delete(code)
    return tooManyMisses(store, nowMs) ? 'limited' : pair ? 'expired' : 'missing'
  }
  return pair
}

function tooManyMisses(store, nowMs) {
  const recent = store.misses.filter((at) => nowMs - at < MISS_WINDOW_MS)
  recent.push(nowMs)
  store.misses = recent
  return recent.length > MISS_LIMIT
}

function pairFailure(reason) {
  if (reason === 'limited') return json(429, { error: 'pair_limited' })
  if (reason === 'expired') return json(404, { error: 'pair_expired' })
  return json(404, { error: 'pair_not_found' })
}

function parseSdp(bodyText) {
  let data
  try {
    data = JSON.parse(bodyText || '')
  } catch {
    return { error: true }
  }
  if (!data || typeof data.sdp !== 'string' || data.sdp.length < 1 || data.sdp.length > SDP_MAX) {
    return { error: true }
  }
  return { sdp: data.sdp }
}

function json(status, body) {
  return { status, body }
}

function send(res, result) {
  res.statusCode = result.status
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.setHeader('cache-control', 'no-store')
  res.end(JSON.stringify(result.body))
}

function readBody(req, cb) {
  if (req.method === 'GET' || req.method === 'HEAD') {
    cb(null, '')
    return
  }
  const chunks = []
  let size = 0
  let settled = false
  const finish = (err, raw) => {
    if (settled) return
    settled = true
    cb(err, raw ?? '')
  }
  req.on('data', (chunk) => {
    size += chunk.length
    if (size > BODY_MAX) {
      finish(new Error('too_large'))
      req.destroy()
      return
    }
    chunks.push(chunk)
  })
  req.on('end', () => finish(null, Buffer.concat(chunks).toString('utf8')))
  req.on('error', (err) => finish(err))
}

/** HTTP/1 sends Host. Vite's HTTPS server is HTTP/2 and sends :authority instead. */
export function requestHost(req) {
  const headers = req?.headers ?? {}
  const authority = headers[':authority'] || headers.host || req?.authority || ''
  const value = Array.isArray(authority) ? authority[0] : authority
  return String(value ?? '')
}

function splitHost(host) {
  if (host.startsWith('[')) {
    const end = host.indexOf(']')
    const hostname = end === -1 ? host : host.slice(1, end)
    const port = end === -1 ? '' : host.slice(end + 1).replace(/^:/, '')
    return { hostname, port }
  }
  const idx = host.lastIndexOf(':')
  if (idx > -1 && host.indexOf(':') === idx) {
    return { hostname: host.slice(0, idx), port: host.slice(idx + 1) }
  }
  return { hostname: host, port: '' }
}

function isLinkLocal(address) {
  return address.startsWith('169.254.')
}

function rankAddress(row) {
  // Virtual interfaces stay behind a real NIC, but any private address
  // stays ahead of a public one so the QR does not point at the WAN.
  const virtual =
    /^(docker|br-|veth|virbr|cni|flannel|tun|tap|utun|zt|vmnet|vboxnet|vethernet|wsl|tailscale|zerotier|npc)/i.test(
      row.name,
    )
      ? 3
      : 0
  const [a, b] = row.address.split('.').map(Number)
  if (a === 192 && b === 168) return virtual
  if (a === 10) return 1 + virtual
  if (a === 172 && b >= 16 && b <= 31) return 2 + virtual
  return 6 + virtual
}
