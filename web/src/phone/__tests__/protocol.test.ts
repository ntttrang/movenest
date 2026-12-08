import { describe, expect, it, vi } from 'vitest'
import { mountPhoneSender } from '../mountPhone'
import { mountPhoneReceiver } from '../mountReceiver'
import {
  PHONE_CODE_EXPIRED,
  PHONE_KEEP_OPEN,
  PHONE_NAT_BLOCKED,
  PHONE_SIGN_IN,
  STUN_ONLY,
  assertStunOnly,
  httpPairTransport,
  pollSdp,
  readLocalPageOrigin,
  shouldReturnToWebcam,
  waitForLocalSdp,
  type IcePeer,
} from '../protocol'

describe('phone cam signaling', () => {
  it('uses STUN only', () => {
    expect(STUN_ONLY.map((server) => server.urls)).toEqual(['stun:stun.l.google.com:19302'])
    expect(() => assertStunOnly([{ urls: 'turn:example:3478' }])).toThrow(/TURN/)
    expect(() => assertStunOnly(STUN_ONLY)).not.toThrow()
  })

  it('posts the local SDP only after ICE gathering completes', async () => {
    const listeners = new Set<() => void>()
    const peer: IcePeer = {
      iceGatheringState: 'gathering',
      localDescription: { sdp: 'full-sdp' },
      addEventListener: (_type, listener) => listeners.add(listener),
      removeEventListener: (_type, listener) => listeners.delete(listener),
    }
    const pending = waitForLocalSdp(peer, 50)
    peer.iceGatheringState = 'complete'
    for (const listener of listeners) listener()
    await expect(pending).resolves.toBe('full-sdp')
  })

  it('rejects when gathering does not finish', async () => {
    const peer: IcePeer = {
      iceGatheringState: 'gathering',
      localDescription: null,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }
    await expect(waitForLocalSdp(peer, 5)).rejects.toThrow(PHONE_NAT_BLOCKED)
  })

  it('treats a dropped connection as a return to the webcam', () => {
    expect(shouldReturnToWebcam('failed')).toBe(true)
    expect(shouldReturnToWebcam('disconnected')).toBe(true)
    expect(shouldReturnToWebcam('closed')).toBe(true)
    expect(shouldReturnToWebcam('connected')).toBe(false)
  })

  it('polls until the other side posts an SDP', async () => {
    const reads = [null, null, 'answer-sdp']
    const sdp = await pollSdp(async () => reads.shift() ?? null, {
      intervalMs: 1,
      attempts: 5,
      sleep: async () => undefined,
    })
    expect(sdp).toBe('answer-sdp')
  })

  it('sends the phone offer without a token and the laptop create with one', async () => {
    const calls: Array<{ url: string; method: string; auth: string | null }> = []
    const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const headers = new Headers(init?.headers)
      calls.push({
        url: String(input),
        method: init?.method ?? 'GET',
        auth: headers.get('authorization'),
      })
      if (String(input).endsWith('/pair')) {
        return new Response(JSON.stringify({ code: '123456', pairId: 'pair-1' }), { status: 201 })
      }
      if (init?.method === 'POST') return new Response(JSON.stringify({ ok: true }), { status: 200 })
      if (String(input).includes('missing')) {
        return new Response(JSON.stringify({ error: 'pair_expired' }), { status: 404 })
      }
      return new Response(JSON.stringify({ sdp: null }), { status: 200 })
    }) as typeof fetch
    const transport = httpPairTransport('https://api.example', async () => 'token', fetchImpl)
    expect(await transport.createPair()).toEqual({ code: '123456', pairId: 'pair-1' })
    await transport.putOffer('123456', 'offer')
    expect(await transport.getOffer('123456')).toBeNull()
    await expect(transport.getAnswer('missing')).rejects.toThrow(PHONE_CODE_EXPIRED)
    expect(calls[0]?.auth).toBe('Bearer token')
    expect(calls[1]?.auth).toBeNull()
    expect(calls[1]?.method).toBe('POST')
  })

  it('mints a local code with no token and keeps a LAN origin', async () => {
    const getToken = vi.fn(async () => null)
    const fetchImpl = vi.fn(async () => {
      return new Response(
        JSON.stringify({ code: '654321', pairId: 'local-1', origin: 'https://192.168.1.9:5173' }),
        { status: 201 },
      )
    }) as typeof fetch
    const transport = httpPairTransport('', getToken, fetchImpl, { requireAuth: false })
    await expect(transport.createPair()).resolves.toEqual({
      code: '654321',
      pairId: 'local-1',
      origin: 'https://192.168.1.9:5173',
    })
    expect(getToken).not.toHaveBeenCalled()
    const page = await readLocalPageOrigin(async () => new Response(JSON.stringify({ origin: 'https://10.0.0.2:5173' })))
    expect(page).toBe('https://10.0.0.2:5173')
    await expect(readLocalPageOrigin(async () => new Response('<html>', { status: 200 }))).resolves.toBeUndefined()
  })

  it('stops polling when the dialog closes', async () => {
    await expect(
      pollSdp(async () => null, {
        intervalMs: 1,
        attempts: 5,
        sleep: async () => undefined,
        shouldStop: () => true,
      }),
    ).rejects.toThrow(/stopped/)
  })
})

describe('phone cam screens', () => {
  it('shows the code form and the keep-open line after a gathered offer', async () => {
    const host = document.createElement('div')
    const posted: string[] = []
    const handle = mountPhoneSender(host, {
      baseUrl: '',
      initialCode: '123456',
      openCamera: async () => ({ getTracks: () => [] }) as unknown as MediaStream,
      transport: {
        createPair: async () => ({ code: '123456', pairId: 'p' }),
        putOffer: async (_code, sdp) => {
          posted.push(sdp)
        },
        getOffer: async () => null,
        putAnswer: async () => undefined,
        getAnswer: async () => 'answer-sdp',
      },
    })
    expect(host.querySelector('input')?.getAttribute('value')).toBe('123456')
    const Peer = class {
      iceGatheringState: RTCIceGatheringState = 'complete'
      localDescription: { sdp: string } | null = null
      addTrack() {}
      async createOffer() {
        return { type: 'offer' as const, sdp: 'gathered-offer' }
      }
      async setLocalDescription() {
        this.localDescription = { sdp: 'gathered-offer' }
      }
      async setRemoteDescription() {}
      close() {}
      addEventListener() {}
      removeEventListener() {}
    }
    vi.stubGlobal('RTCPeerConnection', Peer)
    host.querySelector('form')?.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }))
    await vi.waitFor(() => {
      expect(host.querySelector('.phone-status')?.textContent).toBe(PHONE_KEEP_OPEN)
    })
    expect(posted).toEqual(['gathered-offer'])
    handle.destroy()
    vi.unstubAllGlobals()
  })

  it('asks the laptop to sign in before minting a code', async () => {
    const host = document.createElement('div')
    const handle = mountPhoneReceiver(host, {
      baseUrl: 'https://api.example',
      getToken: async () => null,
      onStream: () => undefined,
      onClose: () => undefined,
      onLost: () => undefined,
    })
    await vi.waitFor(() => {
      expect(host.querySelector('.phone-status')?.textContent).toBe(PHONE_SIGN_IN)
    })
    handle.destroy()
  })

  it('closes the QR dialog when the remote track arrives but keeps the peer open', async () => {
    const host = document.createElement('div')
    const streams: MediaStream[] = []
    let closed = false
    let peerClosed = false
    const track = {
      fire: null as null | ((event: { streams: MediaStream[] }) => void),
    }
    const remote = { id: 'phone-remote', getTracks: () => [{ stop() {} }] } as unknown as MediaStream

    const Peer = class {
      iceGatheringState: RTCIceGatheringState = 'complete'
      localDescription: { sdp: string } | null = null
      connectionState: RTCPeerConnectionState = 'connected'
      addEventListener(type: string, listener: EventListenerOrEventListenerObject) {
        if (type === 'track') {
          track.fire = listener as unknown as (event: { streams: MediaStream[] }) => void
        }
      }
      removeEventListener() {}
      async setRemoteDescription() {}
      async createAnswer() {
        return { type: 'answer' as const, sdp: 'answer-sdp' }
      }
      async setLocalDescription() {
        this.localDescription = { sdp: 'answer-sdp' }
      }
      close() {
        peerClosed = true
      }
    }
    vi.stubGlobal('RTCPeerConnection', Peer)

    const handle = mountPhoneReceiver(host, {
      baseUrl: '',
      local: true,
      pairTtlMs: 60_000,
      origin: 'https://movenest.example',
      getToken: async () => null,
      onStream: (stream) => streams.push(stream),
      onClose: () => {
        closed = true
      },
      onLost: () => undefined,
      transport: {
        createPair: async () => ({ code: '424242', pairId: 'p', origin: 'https://movenest.example' }),
        putOffer: async () => undefined,
        getOffer: async () => 'offer-sdp',
        putAnswer: async () => undefined,
        getAnswer: async () => null,
      },
    })

    await vi.waitFor(() => {
      expect(host.querySelector('.phone-dialog')).toBeTruthy()
      expect(host.querySelector('svg.phone-qr-svg')).toBeTruthy()
      expect(track.fire).not.toBeNull()
    })
    expect(streams).toEqual([])
    expect(host.querySelector('.phone-dialog')).toBeTruthy()

    track.fire!({ streams: [remote] })
    await vi.waitFor(() => {
      expect(streams).toEqual([remote])
    })
    expect(host.querySelector('.phone-dialog')).toBeNull()
    expect(host.querySelector('.phone-cancel')).toBeNull()
    expect(peerClosed).toBe(false)
    expect(closed).toBe(false)

    handle.destroy()
    expect(peerClosed).toBe(true)
    vi.unstubAllGlobals()
  })

  it('Cancel before a remote track still aborts via onClose', async () => {
    const host = document.createElement('div')
    let closed = false
    const handle = mountPhoneReceiver(host, {
      baseUrl: '',
      local: true,
      pairTtlMs: 60_000,
      getToken: async () => null,
      onStream: () => undefined,
      onClose: () => {
        closed = true
        handle.destroy()
      },
      onLost: () => undefined,
      transport: {
        createPair: async () => ({ code: '111111', pairId: 'p' }),
        putOffer: async () => undefined,
        getOffer: async () => null,
        putAnswer: async () => undefined,
        getAnswer: async () => null,
      },
    })
    await vi.waitFor(() => {
      expect(host.querySelector('.phone-cancel')).toBeTruthy()
    })
    host.querySelector('.phone-cancel')?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(closed).toBe(true)
    expect(host.querySelector('.phone-dialog')).toBeNull()
  })

  it('Escape while the QR is open aborts via onClose', async () => {
    const host = document.createElement('div')
    document.body.appendChild(host)
    let closed = false
    const handle = mountPhoneReceiver(host, {
      baseUrl: '',
      local: true,
      pairTtlMs: 60_000,
      origin: 'https://movenest.example',
      getToken: async () => null,
      onStream: () => undefined,
      onClose: () => {
        closed = true
        handle.destroy()
        host.remove()
      },
      onLost: () => undefined,
      transport: {
        createPair: async () => ({ code: '555555', pairId: 'p', origin: 'https://movenest.example' }),
        putOffer: async () => undefined,
        getOffer: async () => null,
        putAnswer: async () => undefined,
        getAnswer: async () => null,
      },
    })
    await vi.waitFor(() => {
      expect(host.querySelector('svg.phone-qr-svg')).toBeTruthy()
      expect(host.querySelector('.phone-code')?.textContent).toBe('555555')
    })
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    expect(closed).toBe(true)
    expect(document.querySelector('.phone-dialog')).toBeNull()
  })

  it('shows a LAN QR in local mode without signing in', async () => {
    const host = document.createElement('div')
    const handle = mountPhoneReceiver(host, {
      baseUrl: '',
      local: true,
      pairTtlMs: 60_000,
      getToken: async () => null,
      onStream: () => undefined,
      onClose: () => undefined,
      onLost: () => undefined,
      transport: {
        createPair: async () => ({ code: '222222', pairId: 'local-2', origin: 'https://192.168.1.20:5173' }),
        putOffer: async () => undefined,
        getOffer: async () => null,
        putAnswer: async () => undefined,
        getAnswer: async () => null,
      },
    })
    await vi.waitFor(() => {
      expect(host.querySelector('svg')?.getAttribute('data-phone-url')).toBe(
        'https://192.168.1.20:5173/?code=222222#/phone',
      )
    })
    expect(host.querySelector('.phone-code')?.textContent).toBe('222222')
    expect(host.textContent).not.toContain(PHONE_SIGN_IN)
    handle.destroy()
  })

  it('uses the dev server LAN origin when cloud pairing does not send one', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ origin: 'https://192.168.1.20:5173' }), { status: 200 })),
    )
    const host = document.createElement('div')
    const handle = mountPhoneReceiver(host, {
      baseUrl: 'https://api.example',
      getToken: async () => 'token',
      pairTtlMs: 60_000,
      origin: 'https://localhost:5173',
      onStream: () => undefined,
      onClose: () => undefined,
      onLost: () => undefined,
      transport: {
        createPair: async () => ({ code: '333333', pairId: 'cloud' }),
        putOffer: async () => undefined,
        getOffer: async () => null,
        putAnswer: async () => undefined,
        getAnswer: async () => null,
      },
    })
    await vi.waitFor(() => {
      expect(host.querySelector('svg')?.getAttribute('data-phone-url')).toBe(
        'https://192.168.1.20:5173/?code=333333#/phone',
      )
    })
    handle.destroy()
    vi.unstubAllGlobals()
  })
})
