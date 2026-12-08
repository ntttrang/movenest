// @vitest-environment node
import { createServer, request as httpRequest } from 'node:http'
import { createSecureServer, connect as connectHttp2 } from 'node:http2'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, afterEach } from 'vitest'
import { ensureLocalCert } from './cert.mjs'
import {
  MISS_LIMIT,
  PAIR_CAP,
  PAIR_TTL_MS,
  createPairStore,
  handlePair,
  lanIpv4,
  phoneSignalMiddleware,
  publicOrigin,
  requestHost,
} from './signal.mjs'

const wifi = {
  lo: [{ address: '127.0.0.1', family: 'IPv4', internal: true }],
  docker0: [{ address: '172.17.0.1', family: 'IPv4', internal: false }],
  wlan0: [{ address: '192.168.1.20', family: 'IPv4', internal: false }],
  eth0: [{ address: '203.0.113.8', family: 'IPv4', internal: false }],
}

describe('lanIpv4', () => {
  it('prefers a real Wi-Fi address over docker, vmnet, and public interfaces', () => {
    expect(lanIpv4(wifi)).toBe('192.168.1.20')
    expect(lanIpv4({ docker0: wifi.docker0, eth0: wifi.eth0 })).toBe('172.17.0.1')
    expect(lanIpv4({ lo: wifi.lo })).toBeNull()
    expect(
      lanIpv4({
        vmnet8: [{ address: '192.168.56.1', family: 'IPv4', internal: false }],
        wlan0: [{ address: '10.0.0.8', family: 'IPv4', internal: false }],
      }),
    ).toBe('10.0.0.8')
  })
})

describe('requestHost', () => {
  it('reads the HTTP/2 authority when Host is absent', () => {
    expect(requestHost({ headers: { ':authority': '127.0.0.1:5173' } })).toBe('127.0.0.1:5173')
    expect(requestHost({ headers: { host: 'localhost:4173' } })).toBe('localhost:4173')
  })
})

describe('publicOrigin', () => {
  it('rewrites localhost only when the server is advertising the LAN', () => {
    expect(
      publicOrigin({ host: '127.0.0.1:5173', encrypted: true, interfaces: wifi, advertiseLan: true }),
    ).toBe('https://192.168.1.20:5173')
    expect(
      publicOrigin({ host: 'localhost:4173', encrypted: false, interfaces: wifi, advertiseLan: true }),
    ).toBe('http://192.168.1.20:4173')
    expect(publicOrigin({ host: '127.0.0.1:5173', encrypted: false, interfaces: wifi })).toBe(
      'http://127.0.0.1:5173',
    )
    expect(
      publicOrigin({ host: '192.168.1.20:5173', encrypted: true, interfaces: wifi }),
    ).toBe('https://192.168.1.20:5173')
  })
})

describe('local /pair routes', () => {
  const interfaces = { wlan0: wifi.wlan0 }

  function pair(store, method, path, bodyText, nowMs = 1_000) {
    return handlePair(store, {
      method,
      path,
      bodyText,
      host: 'localhost:5173',
      encrypted: true,
      nowMs,
      interfaces,
      advertiseLan: true,
    })
  }

  it('mints a code whose origin is the LAN address, then exchanges one offer and one answer', () => {
    const store = createPairStore()
    const created = pair(store, 'POST', '/pair')
    expect(created.status).toBe(201)
    expect(created.body.code).toMatch(/^\d{6}$/)
    expect(created.body.pairId).toMatch(/^local-/)
    expect(created.body.origin).toBe('https://192.168.1.20:5173')

    const code = created.body.code
    expect(pair(store, 'GET', `/pair/${code}/offer`).body).toEqual({ sdp: null })
    expect(pair(store, 'POST', `/pair/${code}/answer`, JSON.stringify({ sdp: 'too-soon' })).body.error).toBe(
      'offer_missing',
    )
    expect(pair(store, 'POST', `/pair/${code}/offer`, JSON.stringify({ sdp: 'offer-sdp' })).status).toBe(200)
    expect(pair(store, 'POST', `/pair/${code}/offer`, JSON.stringify({ sdp: 'again' })).body).toEqual({
      error: 'pair_used',
    })
    expect(pair(store, 'GET', `/pair/${code}/offer`).body).toEqual({ sdp: 'offer-sdp' })
    expect(pair(store, 'POST', `/pair/${code}/answer`, JSON.stringify({ sdp: 'answer-sdp' })).status).toBe(200)
    expect(pair(store, 'POST', `/pair/${code}/answer`, JSON.stringify({ sdp: 'again' })).status).toBe(409)
    expect(pair(store, 'GET', `/pair/${code}/answer`).body).toEqual({ sdp: 'answer-sdp' })
  })

  it('expires the code and rejects a bad body', () => {
    const store = createPairStore()
    const created = pair(store, 'POST', '/pair', '', 5_000)
    const code = created.body.code
    expect(pair(store, 'GET', `/pair/${code}/offer`, '', 5_000 + PAIR_TTL_MS).body.error).toBe('pair_expired')
    expect(pair(store, 'GET', '/pair/000000/offer').body.error).toBe('pair_not_found')
    expect(pair(store, 'POST', `/pair/${code}/offer`, '{', 5_000).status).toBe(400)
    expect(pair(store, 'POST', `/pair/${code}/offer`, JSON.stringify({ sdp: '' }), 5_000).status).toBe(400)
  })

  it('keeps at most a handful of codes and slows unknown-code probes', () => {
    const store = createPairStore()
    const codes = []
    for (let i = 0; i < PAIR_CAP + 2; i++) codes.push(pair(store, 'POST', '/pair', '', 1_000 + i).body.code)
    expect(store.pairs.size).toBe(PAIR_CAP)
    expect(store.pairs.has(codes[0])).toBe(false)
    expect(store.pairs.has(codes.at(-1))).toBe(true)
    for (let i = 0; i < MISS_LIMIT; i++) {
      expect(pair(store, 'GET', '/pair/000000/offer', '', 2_000).status).toBe(404)
    }
    expect(pair(store, 'GET', '/pair/000000/offer', '', 2_000).status).toBe(429)
  })
})

describe('pair HTTP middleware', () => {
  /** @type {import('node:http').Server | null} */
  let server = null

  afterEach(async () => {
    if (!server) return
    server.close()
    await once(server, 'close')
    server = null
  })

  it('serves POST /pair on loopback and reports the LAN origin', async () => {
    const mw = phoneSignalMiddleware({
      wlan0: [{ address: '10.4.4.4', family: 'IPv4', internal: false }],
    })
    mw.setAdvertiseLan(true)
    server = createServer((req, res) => {
      mw(req, res, () => {
        res.statusCode = 404
        res.end()
      })
    })
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const addr = server.address()
    const port = typeof addr === 'object' && addr ? addr.port : 0
    const created = await call(port, 'POST', '/pair', '{}')
    expect(created.status).toBe(201)
    expect(created.body.origin).toBe(`http://10.4.4.4:${port}`)
    const code = created.body.code
    const posted = await call(port, 'POST', `/pair/${code}/offer`, JSON.stringify({ sdp: 'v=0' }))
    expect(posted.status).toBe(200)
    const read = await call(port, 'GET', `/pair/${code}/offer`)
    expect(read.body).toEqual({ sdp: 'v=0' })
    const other = await call(port, 'GET', '/index.html')
    expect(other.status).toBe(404)
  })

  it('keeps the port when Vite serves HTTPS over HTTP/2', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'movenest-h2-'))
    const interfaces = { wlan0: [{ address: '10.8.8.8', family: 'IPv4', internal: false }] }
    const tls = ensureLocalCert({ dir, interfaces })
    const mw = phoneSignalMiddleware(interfaces)
    mw.setAdvertiseLan(true)
    server = createSecureServer({ key: tls.key, cert: tls.cert }, (req, res) => {
      mw(req, res, () => {
        res.statusCode = 404
        res.end()
      })
    })
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const addr = server.address()
    const port = typeof addr === 'object' && addr ? addr.port : 0
    const created = await http2Post(port)
    expect(created.status).toBe(201)
    expect(created.body.origin).toBe(`https://10.8.8.8:${port}`)
    rmSync(dir, { recursive: true, force: true })
  })
})

function http2Post(port) {
  return new Promise((resolve, reject) => {
    const client = connectHttp2(`https://127.0.0.1:${port}`, { rejectUnauthorized: false })
    client.on('error', reject)
    const req = client.request({ ':method': 'POST', ':path': '/pair' })
    const chunks = []
    req.on('response', (headers) => {
      req.on('data', (chunk) => chunks.push(chunk))
      req.on('end', () => {
        client.close()
        const text = Buffer.concat(chunks).toString('utf8')
        resolve({ status: Number(headers[':status']), body: text ? JSON.parse(text) : {} })
      })
    })
    req.on('error', reject)
    req.end('{}')
  })
}

function call(port, method, path, body) {
  return new Promise((resolve, reject) => {
    const req = httpRequest(
      {
        hostname: '127.0.0.1',
        port,
        method,
        path,
        headers: body
          ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) }
          : {},
      },
      (res) => {
        const chunks = []
        res.on('data', (chunk) => chunks.push(chunk))
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8')
          let parsed = {}
          if (text) {
            try {
              parsed = JSON.parse(text)
            } catch {
              parsed = { raw: text }
            }
          }
          resolve({ status: res.statusCode, body: parsed })
        })
      },
    )
    req.on('error', reject)
    if (body) req.write(body)
    req.end()
  })
}
