// @vitest-environment node
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { ensureLocalCert, sanIps } from './cert.mjs'

const dir = mkdtempSync(join(tmpdir(), 'movenest-cert-'))

afterAll(() => {
  rmSync(dir, { recursive: true, force: true })
})

function interfaces(ip) {
  return { wlan0: [{ address: ip, family: 'IPv4', internal: false }] }
}

function san() {
  return execFileSync('openssl', ['x509', '-in', join(dir, 'cert.pem'), '-noout', '-ext', 'subjectAltName'], {
    encoding: 'utf8',
  })
}

describe('ensureLocalCert', () => {
  it('writes a local certificate and refreshes it when the LAN address changes', () => {
    const first = ensureLocalCert({ dir, interfaces: interfaces('10.1.2.3') })
    expect(first.key.length).toBeGreaterThan(0)
    expect(first.cert.length).toBeGreaterThan(0)
    expect(san()).toMatch(/localhost/)
    expect(san()).toMatch(/10\.1\.2\.3/)
    const keyBefore = readFileSync(join(dir, 'key.pem'))
    ensureLocalCert({ dir, interfaces: interfaces('10.1.2.3') })
    expect(readFileSync(join(dir, 'key.pem')).equals(keyBefore)).toBe(true)
    ensureLocalCert({ dir, interfaces: interfaces('10.9.9.9') })
    expect(san()).toMatch(/10\.9\.9\.9/)
    expect(readFileSync(join(dir, 'key.pem')).equals(keyBefore)).toBe(false)
  })

  it('does not treat a longer address as the same SAN entry and replaces a cert with under a day left', () => {
    const nested = mkdtempSync(join(tmpdir(), 'movenest-cert-exact-'))
    try {
      ensureLocalCert({ dir: nested, interfaces: interfaces('10.1.2.3') })
      const before = readFileSync(join(nested, 'key.pem'))
      ensureLocalCert({ dir: nested, interfaces: interfaces('10.1.2.30') })
      const text = execFileSync(
        'openssl',
        ['x509', '-in', join(nested, 'cert.pem'), '-noout', '-ext', 'subjectAltName'],
        { encoding: 'utf8' },
      )
      expect(sanIps(text).has('10.1.2.30')).toBe(true)
      expect(sanIps(text).has('10.1.2.3')).toBe(false)
      expect(readFileSync(join(nested, 'key.pem')).equals(before)).toBe(false)

      const expiredDir = mkdtempSync(join(tmpdir(), 'movenest-cert-old-'))
      execFileSync('openssl', [
        'req',
        '-x509',
        '-newkey',
        'rsa:2048',
        '-keyout',
        join(expiredDir, 'key.pem'),
        '-out',
        join(expiredDir, 'cert.pem'),
        '-days',
        '1',
        '-nodes',
        '-subj',
        '/CN=movenest-local',
        '-addext',
        'subjectAltName=DNS:localhost,IP:127.0.0.1,IP:10.4.4.4',
      ])
      const expiredKey = readFileSync(join(expiredDir, 'key.pem'))
      ensureLocalCert({ dir: expiredDir, interfaces: interfaces('10.4.4.4') })
      expect(readFileSync(join(expiredDir, 'key.pem')).equals(expiredKey)).toBe(false)
      rmSync(expiredDir, { recursive: true, force: true })
    } finally {
      rmSync(nested, { recursive: true, force: true })
    }
  })
})
