import {
  PHONE_NAT_BLOCKED,
  PHONE_SIGN_IN,
  STUN_ONLY,
  assertStunOnly,
  httpPairTransport,
  pollSdp,
  readLocalPageOrigin,
  shouldReturnToWebcam,
  waitForLocalSdp,
  type PairTransport,
} from './protocol'
import { PAIR_TTL_MS, clearPhoneQr, paintPhoneQr, phonePairUrl } from './qr'

export interface PhoneReceiverHandle {
  /** Tear down UI and the RTCPeerConnection. */
  destroy: () => void
  /** Hide the QR dialog only; keep the peer and remote tracks alive. */
  dismiss: () => void
}

/**
 * Laptop side. Mints a code, shows a scannable QR (plus digits + URL), waits for
 * the phone's full offer, posts one answer, and hands the remote stream to the
 * existing camera path. A dropped connection returns via `onLost`.
 */
export function mountPhoneReceiver(
  host: HTMLElement,
  opts: {
    baseUrl: string
    getToken: () => Promise<string | null>
    onStream: (stream: MediaStream) => void
    onClose: () => void
    onLost: () => void
    transport?: PairTransport
    pageUrl?: string
    /** Override the 10-minute code lifetime (tests). */
    pairTtlMs?: number
    origin?: string
    /**
     * Laptop signaling (no Cognito). Skips the sign-in gate and accepts a
     * LAN origin from POST /pair. Cloud mode leaves this unset.
     */
    local?: boolean
  },
): PhoneReceiverHandle {
  assertStunOnly(STUN_ONLY)
  let stopped = false
  let uiDismissed = false
  let pc: RTCPeerConnection | null = null
  let refreshTimer: ReturnType<typeof setTimeout> | null = null
  let pollGeneration = 0
  host.innerHTML = `
    <div class="phone-dialog" role="dialog" aria-modal="true" aria-label="Use phone camera">
      <p class="brand">Use phone camera</p>
      <div class="phone-qr" hidden></div>
      <p class="phone-code" aria-live="polite"></p>
      <p class="phone-link"></p>
      <p class="phone-status" role="status">Starting…</p>
      <button type="button" class="btn ghost phone-cancel">Cancel</button>
    </div>
  `
  const qrEl = host.querySelector('.phone-qr') as HTMLElement
  const codeEl = host.querySelector('.phone-code') as HTMLElement
  const linkEl = host.querySelector('.phone-link') as HTMLElement
  const status = host.querySelector('.phone-status') as HTMLElement
  host.querySelector('.phone-cancel')?.addEventListener('click', () => opts.onClose())

  const transport =
    opts.transport ??
    httpPairTransport(opts.baseUrl, opts.getToken, fetch, { requireAuth: !opts.local })
  const ttlMs = opts.pairTtlMs ?? PAIR_TTL_MS
  const origin = opts.origin ?? (typeof location !== 'undefined' ? location.origin : '')

  /** Escape aborts while the QR is up so it cannot stick over Home. */
  const onKeydown = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && !uiDismissed && !stopped) opts.onClose()
  }
  window.addEventListener('keydown', onKeydown)
  void startPairing()

  function clearRefresh(): void {
    if (refreshTimer !== null) {
      clearTimeout(refreshTimer)
      refreshTimer = null
    }
  }

  /** Remove the overlay without closing the peer connection. */
  function dismissUi(): void {
    if (uiDismissed || stopped) return
    uiDismissed = true
    clearRefresh()
    window.removeEventListener('keydown', onKeydown)
    host.innerHTML = ''
    host.remove()
  }

  async function showCode(code: string, pageOrigin?: string): Promise<string> {
    const page = opts.pageUrl ?? phonePairUrl(pageOrigin || origin, code)
    codeEl.textContent = code
    linkEl.textContent = `On the phone, open ${page}`
    await paintPhoneQr(qrEl, page)
    return page
  }

  async function startPairing(): Promise<void> {
    clearRefresh()
    const gen = ++pollGeneration
    try {
      if (!opts.local) {
        const token = await opts.getToken()
        if (!token) {
          clearPhoneQr(qrEl)
          codeEl.textContent = ''
          linkEl.textContent = ''
          status.textContent = PHONE_SIGN_IN
          return
        }
      }
      if (typeof RTCPeerConnection === 'undefined' && !opts.transport) {
        throw new Error(PHONE_NAT_BLOCKED)
      }
      const created = await transport.createPair()
      if (stopped || gen !== pollGeneration) return
      const pageOrigin = created.origin ?? (await readLocalPageOrigin())
      if (stopped || gen !== pollGeneration) return
      await showCode(created.code, pageOrigin)
      status.textContent = 'Waiting for the phone to send its camera…'
      const expiresIn = Math.max(0, ttlMs)
      refreshTimer = setTimeout(() => {
        if (stopped) return
        status.textContent = 'Code expired. Getting a new one…'
        void startPairing()
      }, expiresIn)

      const offer = await pollSdp(() => transport.getOffer(created.code), {
        intervalMs: 750,
        attempts: Math.max(4, Math.ceil(ttlMs / 750)),
        shouldStop: () => stopped || gen !== pollGeneration,
      })
      if (stopped || gen !== pollGeneration) return
      clearRefresh()
      pc = new RTCPeerConnection({ iceServers: STUN_ONLY })
      pc.addEventListener('track', (event) => {
        const remote = event.streams[0]
        if (!remote) return
        opts.onStream(remote)
        // Owner choice: auto-close QR when video arrives; keep the peer.
        dismissUi()
      })
      pc.addEventListener('connectionstatechange', () => {
        if (stopped || !pc) return
        if (shouldReturnToWebcam(pc.connectionState)) opts.onLost()
      })
      await pc.setRemoteDescription({ type: 'offer', sdp: offer })
      const answer = await pc.createAnswer()
      await pc.setLocalDescription(answer)
      const sdp = await waitForLocalSdp(pc)
      await transport.putAnswer(created.code, sdp)
      if (stopped || gen !== pollGeneration || uiDismissed) return
      status.textContent = 'Connected. You can set the phone down.'
    } catch (err) {
      if (stopped || gen !== pollGeneration || uiDismissed) return
      status.textContent = err instanceof Error ? err.message : PHONE_NAT_BLOCKED
    }
  }

  return {
    dismiss: dismissUi,
    destroy() {
      stopped = true
      pollGeneration += 1
      clearRefresh()
      window.removeEventListener('keydown', onKeydown)
      pc?.close()
      pc = null
      host.innerHTML = ''
      uiDismissed = true
    },
  }
}
