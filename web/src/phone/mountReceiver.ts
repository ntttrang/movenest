import {
  PHONE_NAT_BLOCKED,
  PHONE_SIGN_IN,
  STUN_ONLY,
  assertStunOnly,
  httpPairTransport,
  pollSdp,
  shouldReturnToWebcam,
  waitForLocalSdp,
  type PairTransport,
} from './protocol'

export interface PhoneReceiverHandle {
  destroy: () => void
}

/**
 * Laptop side. Mints a code, waits for the phone's full offer, posts one
 * answer, and hands the remote stream to the existing camera path.
 * A dropped connection returns the caller to the webcam via `onLost`.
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
  },
): PhoneReceiverHandle {
  assertStunOnly(STUN_ONLY)
  let stopped = false
  let pc: RTCPeerConnection | null = null
  host.innerHTML = `
    <div class="phone-dialog" role="dialog" aria-modal="true" aria-label="Use phone camera">
      <p class="brand">Use phone camera</p>
      <p class="phone-code" aria-live="polite"></p>
      <p class="phone-link"></p>
      <p class="phone-status" role="status">Starting…</p>
      <button type="button" class="btn ghost phone-cancel">Cancel</button>
    </div>
  `
  const codeEl = host.querySelector('.phone-code') as HTMLElement
  const linkEl = host.querySelector('.phone-link') as HTMLElement
  const status = host.querySelector('.phone-status') as HTMLElement
  host.querySelector('.phone-cancel')?.addEventListener('click', () => opts.onClose())

  const transport = opts.transport ?? httpPairTransport(opts.baseUrl, opts.getToken)
  void run()

  async function run(): Promise<void> {
    try {
      const token = await opts.getToken()
      if (!token) {
        status.textContent = PHONE_SIGN_IN
        return
      }
      if (typeof RTCPeerConnection === 'undefined') throw new Error(PHONE_NAT_BLOCKED)
      const created = await transport.createPair()
      if (stopped) return
      codeEl.textContent = created.code
      const page = opts.pageUrl ?? `${location.origin}/?code=${created.code}#/phone`
      linkEl.textContent = `On the phone, open ${page}`
      status.textContent = 'Waiting for the phone to send its camera…'
      const offer = await pollSdp(() => transport.getOffer(created.code), {
        intervalMs: 750,
        attempts: 80,
      })
      if (stopped) return
      pc = new RTCPeerConnection({ iceServers: STUN_ONLY })
      pc.addEventListener('track', (event) => {
        const remote = event.streams[0]
        if (remote) opts.onStream(remote)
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
      status.textContent = 'Connected. You can set the phone down.'
    } catch (err) {
      status.textContent = err instanceof Error ? err.message : PHONE_NAT_BLOCKED
    }
  }

  return {
    destroy() {
      stopped = true
      pc?.close()
      host.innerHTML = ''
    },
  }
}
