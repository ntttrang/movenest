// @vitest-environment node
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { ensureLocalCert } from './cert.mjs'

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
})
