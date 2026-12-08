/**
 * Phone Cam QR helpers. The encoder (`uqr`) is imported only here so it stays
 * out of the first-load graph and ships with the Phone Cam chunk.
 */

export const PAIR_TTL_MS = 10 * 60 * 1000

/** Full laptop origin + query + hash the phone must open. */
export function phonePairUrl(origin: string, code: string): string {
  const base = origin.replace(/\/$/, '')
  return `${base}/?code=${encodeURIComponent(code)}#/phone`
}

/** Quiet-zone modules around the matrix (scanner-friendly). */
export const QR_BORDER = 4

/**
 * Build a high-contrast SVG QR for `url`. Callers replace any previous SVG
 * when the pairing code changes or expires.
 */
export async function renderPhoneQrSvg(url: string): Promise<SVGSVGElement> {
  const { renderSVG } = await import('uqr')
  const markup = renderSVG(url, { border: QR_BORDER, ecc: 'M' })
  const wrap = document.createElement('div')
  wrap.innerHTML = markup.trim()
  const svg = wrap.querySelector('svg')
  if (!svg) throw new Error('QR render failed')
  svg.setAttribute('role', 'img')
  svg.setAttribute('aria-label', 'Pairing QR code')
  svg.dataset.phoneUrl = url
  svg.classList.add('phone-qr-svg')
  // Force dark modules on a white quiet zone for camera contrast.
  svg.setAttribute('fill', '#111')
  if (!svg.getAttribute('style')?.includes('background')) {
    svg.style.background = '#fff'
  }
  return svg
}

/** Paint (or replace) the QR inside `host`. Returns the encoded URL. */
export async function paintPhoneQr(host: HTMLElement, url: string): Promise<string> {
  const svg = await renderPhoneQrSvg(url)
  host.replaceChildren(svg)
  host.hidden = false
  return url
}

export function clearPhoneQr(host: HTMLElement): void {
  host.replaceChildren()
  host.hidden = true
}
