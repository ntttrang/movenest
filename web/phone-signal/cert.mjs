/**
 * Local self-signed certificate for Phone Cam. Phone browsers only expose
 * the camera in a secure context, and a LAN IP is not localhost.
 * Files live in web/.phone-cam-cert/ (gitignored). Never commit the key.
 */
import { spawnSync } from 'node:child_process'
import { chmodSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, unlinkSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { lanIpv4List } from './signal.mjs'

const defaultDir = join(dirname(fileURLToPath(import.meta.url)), '..', '.phone-cam-cert')

export function ensureLocalCert(opts = {}) {
  requireOpenSsl()
  const dir = opts.dir ?? defaultDir
  const ips = lanIpv4List(opts.interfaces)
  mkdirSync(dir, { recursive: true })
  return withCertLock(dir, () => {
    const keyPath = join(dir, 'key.pem')
    const certPath = join(dir, 'cert.pem')
    if (!existsSync(keyPath) || !existsSync(certPath) || !certCovers(certPath, ips)) {
      const tmpKey = join(dir, `key.${process.pid}.pem`)
      const tmpCert = join(dir, `cert.${process.pid}.pem`)
      writeCert(tmpKey, tmpCert, ips)
      renameSync(tmpKey, keyPath)
      renameSync(tmpCert, certPath)
    }
    return {
      key: readFileSync(keyPath),
      cert: readFileSync(certPath),
      fingerprint: certFingerprint(certPath),
    }
  })
}

export function certFingerprint(certPath) {
  return openssl(['x509', '-in', certPath, '-noout', '-fingerprint', '-sha256'], { encoding: 'utf8' }).trim()
}

function requireOpenSsl() {
  const probe = spawnSync('openssl', ['version'], { encoding: 'utf8' })
  if (probe.error || probe.status !== 0) {
    throw new Error(
      'Phone Cam HTTPS needs OpenSSL on PATH. macOS and most Linux already have it. On Windows, install OpenSSL (Git for Windows includes it) and run npm run dev:phone again.',
    )
  }
}

function writeCert(keyPath, certPath, ips) {
  const sans = ['DNS:localhost', 'IP:127.0.0.1', ...ips.map((ip) => `IP:${ip}`)]
  openssl([
    'req',
    '-x509',
    '-newkey',
    'rsa:2048',
    '-keyout',
    keyPath,
    '-out',
    certPath,
    '-days',
    '30',
    '-nodes',
    '-subj',
    '/CN=movenest-local',
    '-addext',
    `subjectAltName=${sans.join(',')}`,
  ])
  chmodSync(keyPath, 0o600)
}

function certCovers(certPath, ips) {
  if (!certStillValid(certPath)) return false
  let text = ''
  try {
    text = openssl(['x509', '-in', certPath, '-noout', '-ext', 'subjectAltName'], { encoding: 'utf8' })
  } catch {
    return false
  }
  const names = sanIps(text)
  if (!text.includes('DNS:localhost') || !names.has('127.0.0.1')) return false
  return ips.every((ip) => names.has(ip))
}

/** Exact SAN IPs. `10.1.2.3` must not count as covering `10.1.2.30`. */
export function sanIps(text) {
  const ips = new Set()
  for (const match of String(text).matchAll(/IP(?: Address)?:(\d+\.\d+\.\d+\.\d+)\b/g)) {
    ips.add(match[1])
  }
  return ips
}

function certStillValid(certPath) {
  // Regenerate when the cert is already expired or expires within a day.
  const probe = spawnSync('openssl', ['x509', '-in', certPath, '-noout', '-checkend', '86400'], { encoding: 'utf8' })
  return probe.status === 0
}

function openssl(args, opts = {}) {
  const result = spawnSync('openssl', args, { encoding: 'utf8', ...opts })
  if (result.error || result.status !== 0) {
    const detail = (result.stderr || result.error?.message || 'openssl failed').trim()
    throw new Error(detail)
  }
  return result.stdout ?? ''
}

function withCertLock(dir, fn) {
  const lockPath = join(dir, 'cert.lock')
  const started = Date.now()
  for (;;) {
    let fd
    try {
      fd = openSync(lockPath, 'wx')
    } catch (err) {
      if (err?.code !== 'EEXIST' || Date.now() - started > 5_000) throw err
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50)
      continue
    }
    try {
      return fn()
    } finally {
      closeSync(fd)
      try {
        unlinkSync(lockPath)
      } catch {
        // Another start already removed it.
      }
    }
  }
}
