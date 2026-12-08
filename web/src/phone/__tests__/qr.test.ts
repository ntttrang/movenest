import { describe, expect, it, vi } from 'vitest'
import jsQR from 'jsqr'
import { encode } from 'uqr'
import { mountPhoneReceiver } from '../mountReceiver'
import { memoryPairTransport } from '../fixtureTransport'
import { PAIR_TTL_MS, QR_BORDER, paintPhoneQr, phonePairUrl, renderPhoneQrSvg } from '../qr'

describe('phonePairUrl', () => {
  it('encodes the full origin, code query, and phone hash', () => {
    expect(phonePairUrl('https://play.example', '042042')).toBe(
      'https://play.example/?code=042042#/phone',
    )
    expect(phonePairUrl('https://play.example/', '999999')).toBe(
      'https://play.example/?code=999999#/phone',
    )
  })
})

describe('Phone Cam QR', () => {
  it('renders an SVG whose payload equals the phone URL', async () => {
    const url = phonePairUrl('https://movenest.example', '123456')
    const host = document.createElement('div')
    await paintPhoneQr(host, url)
    const svg = host.querySelector('svg.phone-qr-svg')
    expect(svg?.getAttribute('aria-label')).toBe('Pairing QR code')
    expect(svg?.getAttribute('data-phone-url')).toBe(url)
    expect(svg?.getAttribute('role')).toBe('img')
  })

  it('decodes back to the same URL', async () => {
    const url = phonePairUrl('https://movenest.example', '654321')
    const svg = await renderPhoneQrSvg(url)
    expect(svg.dataset.phoneUrl).toBe(url)

    // Paint the same matrix the SVG uses into raw RGBA (happy-dom has no canvas 2d).
    const qr = encode(url, { border: QR_BORDER, ecc: 'M' })
    const scale = 8
    const size = qr.size * scale
    const pixels = new Uint8ClampedArray(size * size * 4)
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const black = qr.data[Math.floor(y / scale)]![Math.floor(x / scale)]
        const i = (y * size + x) * 4
        const v = black ? 0 : 255
        pixels[i] = v
        pixels[i + 1] = v
        pixels[i + 2] = v
        pixels[i + 3] = 255
      }
    }
    const decoded = jsQR(pixels, size, size)
    expect(decoded?.data).toBe(url)
  })

  it('regenerates the QR when the pairing code expires', async () => {
    const host = document.createElement('div')
    const transport = memoryPairTransport(100001)
    const handle = mountPhoneReceiver(host, {
      baseUrl: 'https://api.example',
      getToken: async () => 'token',
      transport,
      pairTtlMs: 500,
      origin: 'https://movenest.example',
      onStream: () => undefined,
      onClose: () => undefined,
      onLost: () => undefined,
    })
    await vi.waitFor(() => {
      expect(host.querySelector('svg')?.getAttribute('data-phone-url')).toBe(
        'https://movenest.example/?code=100001#/phone',
      )
    })
    expect(host.querySelector('.phone-code')?.textContent).toBe('100001')
    await vi.waitFor(
      () => {
        expect(host.querySelector('svg')?.getAttribute('data-phone-url')).toBe(
          'https://movenest.example/?code=100002#/phone',
        )
      },
      { timeout: 2_000 },
    )
    expect(host.querySelector('.phone-code')?.textContent).toBe('100002')
    expect(PAIR_TTL_MS).toBe(10 * 60 * 1000)
    handle.destroy()
  })
})
