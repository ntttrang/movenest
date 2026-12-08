/**
 * Phone Cam signaling helpers. Video stays on the LAN: STUN only, no TURN.
 * The offer and the answer are posted only after ICE gathering finishes
 * (non-trickle), so the HTTP poll does not need a trickle channel.
 */

export const STUN_ONLY: RTCIceServer[] = [{ urls: 'stun:stun.l.google.com:19302' }]

export const PHONE_KEEP_OPEN =
  'Keep this page open. The laptop is using this phone as the camera.'

export const PHONE_NAT_BLOCKED =
  'Same Wi-Fi is required. This network blocked the direct connection. MoveNest does not use a relay server.'

export const PHONE_SIGN_IN = 'Sign in on this laptop to use a phone as the camera.'

export const PHONE_CODE_EXPIRED = 'That code expired. Start pairing again on the laptop.'

export function assertStunOnly(servers: readonly RTCIceServer[]): void {
  for (const server of servers) {
    const urls = Array.isArray(server.urls) ? server.urls : [server.urls]
    if (urls.some((url) => url.startsWith('turn:') || url.startsWith('turns:'))) {
      throw new Error('Phone Cam does not use a TURN server')
    }
  }
}

export interface IcePeer {
  iceGatheringState: RTCIceGatheringState
  localDescription: { sdp?: string } | null
  addEventListener(type: 'icegatheringstatechange', listener: () => void): void
  removeEventListener(type: 'icegatheringstatechange', listener: () => void): void
}

/** Resolves with the local SDP once gathering is complete. Rejects on timeout. */
export function waitForLocalSdp(peer: IcePeer, timeoutMs = 12_000): Promise<string> {
  const ready = (): string | null =>
    peer.iceGatheringState === 'complete' && peer.localDescription?.sdp
      ? peer.localDescription.sdp
      : null
  const existing = ready()
  if (existing) return Promise.resolve(existing)
  return new Promise((resolve, reject) => {
    const onChange = () => {
      const sdp = ready()
      if (!sdp) return
      clearTimeout(timer)
      peer.removeEventListener('icegatheringstatechange', onChange)
      resolve(sdp)
    }
    const timer = setTimeout(() => {
      peer.removeEventListener('icegatheringstatechange', onChange)
      reject(new Error(PHONE_NAT_BLOCKED))
    }, timeoutMs)
    peer.addEventListener('icegatheringstatechange', onChange)
  })
}

export function shouldReturnToWebcam(state: RTCPeerConnectionState): boolean {
  return state === 'failed' || state === 'disconnected' || state === 'closed'
}

export interface PairTransport {
  createPair(): Promise<{ code: string; pairId: string; origin?: string }>
  putOffer(code: string, sdp: string): Promise<void>
  getOffer(code: string): Promise<string | null>
  putAnswer(code: string, sdp: string): Promise<void>
  getAnswer(code: string): Promise<string | null>
}

export async function pollSdp(
  read: () => Promise<string | null>,
  opts: {
    intervalMs: number
    attempts: number
    sleep?: (ms: number) => Promise<void>
    shouldStop?: () => boolean
  },
): Promise<string> {
  const sleep = opts.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)))
  for (let attempt = 0; attempt < opts.attempts; attempt++) {
    if (opts.shouldStop?.()) throw new Error('stopped')
    const sdp = await read()
    if (sdp) return sdp
    if (attempt < opts.attempts - 1) await sleep(opts.intervalMs)
  }
  throw new Error(PHONE_NAT_BLOCKED)
}

async function readBody(res: Response): Promise<{ sdp?: unknown; error?: unknown }> {
  try {
    return (await res.json()) as { sdp?: unknown; error?: unknown }
  } catch {
    return {}
  }
}

async function readSdp(res: Response): Promise<string | null> {
  const body = await readBody(res)
  if (res.status === 404) {
    if (body.error === 'pair_expired' || body.error === 'pair_not_found') {
      throw new Error(PHONE_CODE_EXPIRED)
    }
    return null
  }
  if (!res.ok) throw new Error(PHONE_NAT_BLOCKED)
  return typeof body.sdp === 'string' ? body.sdp : null
}

function pairPageOrigin(value: unknown): string | undefined {
  if (typeof value !== 'string' || !/^https?:\/\/[^/\s]+$/.test(value)) return undefined
  return value
}

/**
 * Page origin from the laptop dev server. Cloud pairing does not return one.
 * A deployed site has no such route (the HTML shell is not JSON), so this
 * stays empty and the QR keeps `location.origin`.
 */
export async function readLocalPageOrigin(fetchImpl: typeof fetch = fetch): Promise<string | undefined> {
  try {
    const res = await fetchImpl('/local-pair-origin', { cache: 'no-store' })
    if (!res.ok) return undefined
    const body = (await res.json()) as { origin?: unknown }
    return pairPageOrigin(body.origin)
  } catch {
    return undefined
  }
}

/**
 * HTTP polling transport. Offer and answer send no Authorization header.
 * Cloud create requires a bearer token. Local create (`requireAuth: false`)
 * does not, and may return the LAN origin to put in the QR.
 */
export function httpPairTransport(
  baseUrl: string,
  getToken: () => Promise<string | null>,
  fetchImpl: typeof fetch = fetch,
  opts: { requireAuth?: boolean } = {},
): PairTransport {
  const root = baseUrl.replace(/\/$/, '')
  const requireAuth = opts.requireAuth !== false
  const pairUrl = (code: string, side: 'offer' | 'answer') =>
    `${root}/pair/${encodeURIComponent(code)}/${side}`

  return {
    async createPair() {
      const headers: Record<string, string> = { 'content-type': 'application/json' }
      if (requireAuth) {
        const token = await getToken()
        if (!token) throw new Error(PHONE_SIGN_IN)
        headers.authorization = `Bearer ${token}`
      }
      const res = await fetchImpl(`${root}/pair`, {
        method: 'POST',
        headers,
        body: '{}',
      })
      if (res.status === 401) throw new Error(PHONE_SIGN_IN)
      if (!res.ok) throw new Error(PHONE_NAT_BLOCKED)
      const body = (await res.json()) as { code?: unknown; pairId?: unknown; origin?: unknown }
      if (typeof body.code !== 'string' || typeof body.pairId !== 'string') {
        throw new Error(PHONE_NAT_BLOCKED)
      }
      const origin = pairPageOrigin(body.origin)
      return origin ? { code: body.code, pairId: body.pairId, origin } : { code: body.code, pairId: body.pairId }
    },
    async putOffer(code, sdp) {
      const res = await fetchImpl(pairUrl(code, 'offer'), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ sdp }),
      })
      if (!res.ok) throw new Error(res.status === 404 ? PHONE_CODE_EXPIRED : PHONE_NAT_BLOCKED)
    },
    getOffer(code) {
      return fetchImpl(pairUrl(code, 'offer')).then(readSdp)
    },
    async putAnswer(code, sdp) {
      const res = await fetchImpl(pairUrl(code, 'answer'), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ sdp }),
      })
      if (!res.ok) throw new Error(res.status === 404 ? PHONE_CODE_EXPIRED : PHONE_NAT_BLOCKED)
    },
    getAnswer(code) {
      return fetchImpl(pairUrl(code, 'answer')).then(readSdp)
    },
  }
}
