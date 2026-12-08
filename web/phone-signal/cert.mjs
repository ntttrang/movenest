/**
 * Local self-signed certificate for Phone Cam. Phone browsers only expose
 * the camera in a secure context, and a LAN IP is not localhost.
 * Files live in web/.phone-cam-cert/ (gitignored). Never commit the key.
 */
import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { lanIpv4 } from './signal.mjs'

const defaultDir = join(dirname(fileURLToPath(import.meta.url)), '..', '.phone-cam-cert')

export function ensureLocalCert(opts = {}) {
  const dir = opts.dir ?? defaultDir
  const lan = lanIpv4(opts.interfaces)
  mkdirSync(dir, { recursive: true })
  const keyPath = join(dir, 'key.pem')
  const certPath = join(dir, 'cert.pem')
  if (!existsSync(keyPath) || !existsSync(certPath) || !certCovers(certPath, lan)) {
    writeCert(keyPath, certPath, lan)
  }
  return {
    key: readFileSync(keyPath),
    cert: readFileSync(certPath),
  }
}

function writeCert(keyPath, certPath, lan) {
  const sans = ['DNS:localhost', 'IP:127.0.0.1']
  if (lan) sans.push(`IP:${lan}`)
  execFileSync(
    'openssl',
    [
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
    ],
    { stdio: 'pipe' },
  )
  chmodSync(keyPath, 0o600)
}

function certCovers(certPath, lan) {
  try {
    const text = execFileSync(
      'openssl',
      ['x509', '-in', certPath, '-noout', '-ext', 'subjectAltName'],
      { encoding: 'utf8' },
    )
    if (!text.includes('localhost') || !text.includes('127.0.0.1')) return false
    if (lan && !text.includes(lan)) return false
    return true
  } catch {
    return false
  }
}
