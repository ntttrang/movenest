import {
  PHONE_KEEP_OPEN,
  PHONE_NAT_BLOCKED,
  STUN_ONLY,
  assertStunOnly,
  httpPairTransport,
  pollSdp,
  waitForLocalSdp,
  type PairTransport,
} from './protocol'

export interface PhoneSenderHandle {
  destroy: () => void
}

/**
 * `#/phone` sender. The phone captures the camera and posts one full offer.
 * Inference stays on the laptop; this page only sends video.
 */
export function mountPhoneSender(
  host: HTMLElement,
  opts: {
    baseUrl: string
    initialCode?: string
    transport?: PairTransport
    openCamera?: () => Promise<MediaStream>
  },
): PhoneSenderHandle {
  assertStunOnly(STUN_ONLY)
  let stopped = false
  let stream: MediaStream | null = null
  let pc: RTCPeerConnection | null = null

  host.innerHTML = `
    <section class="phone-cam" aria-label="Phone camera">
      <p class="brand">MoveNest</p>
      <h1>Phone camera</h1>
      <p class="home-hint">Enter the 6-digit code from the laptop. Video stays on your Wi-Fi.</p>
      <form class="phone-form">
        <label>
          Code
          <input class="phone-code-input" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]{6}" required value="${escapeAttr(opts.initialCode ?? '')}" />
        </label>
        <button type="submit" class="btn primary">Start phone camera</button>
      </form>
      <p class="phone-status" role="status"></p>
      <p><a href="#/">Back</a></p>
    </section>
  `
  const form = host.querySelector('form') as HTMLFormElement
  const status = host.querySelector('.phone-status') as HTMLElement
  const transport = opts.transport ?? httpPairTransport(opts.baseUrl, async () => null)

  form.addEventListener('submit', (event) => {
    event.preventDefault()
    const code = String(new FormData(form).get('code') ?? '').trim()
    if (!/^\d{6}$/.test(code)) {
      status.textContent = 'Enter the 6-digit code from the laptop.'
      return
    }
    void start(code)
  })

  async function start(code: string): Promise<void> {
    status.textContent = 'Opening the camera…'
    try {
      stream = await (opts.openCamera ?? defaultCamera)()
      if (stopped) return
      if (typeof RTCPeerConnection === 'undefined') throw new Error(PHONE_NAT_BLOCKED)
      pc = new RTCPeerConnection({ iceServers: STUN_ONLY })
      for (const track of stream.getTracks()) pc.addTrack(track, stream)
      const offer = await pc.createOffer()
      await pc.setLocalDescription(offer)
      const sdp = await waitForLocalSdp(pc)
      await transport.putOffer(code, sdp)
      status.textContent = 'Waiting for the laptop…'
      const answer = await pollSdp(() => transport.getAnswer(code), { intervalMs: 750, attempts: 80 })
      if (stopped) return
      await pc.setRemoteDescription({ type: 'answer', sdp: answer })
      status.textContent = PHONE_KEEP_OPEN
    } catch (err) {
      status.textContent = err instanceof Error ? err.message : PHONE_NAT_BLOCKED
    }
  }

  return {
    destroy() {
      stopped = true
      pc?.close()
      stream?.getTracks().forEach((track) => track.stop())
      host.innerHTML = ''
    },
  }
}

async function defaultCamera(): Promise<MediaStream> {
  const media = navigator.mediaDevices
  if (!media?.getUserMedia) throw new Error('This browser has no camera API.')
  try {
    return await media.getUserMedia({ video: { facingMode: 'environment' }, audio: false })
  } catch {
    return media.getUserMedia({ video: { facingMode: 'user' }, audio: false })
  }
}

function escapeAttr(value: string): string {
  return value.replace(/[^0-9]/g, '').slice(0, 6)
}
