import type { PairTransport } from './protocol'

/**
 * In-memory pairing for fixture Playwright runs (`?camera=fixture:*&phoneQr=1`).
 * Each createPair mints a new six-digit code so expiry refresh can be tested.
 */
export function memoryPairTransport(start = 424242): PairTransport {
  let next = start
  let offer: string | null = null
  let answer: string | null = null
  let active = ''
  return {
    async createPair() {
      offer = null
      answer = null
      active = String(next % 1_000_000).padStart(6, '0')
      next += 1
      return { code: active, pairId: `fixture-${active}` }
    },
    async putOffer(code, sdp) {
      if (code !== active) throw new Error('pair_expired')
      offer = sdp
    },
    async getOffer(code) {
      return code === active ? offer : null
    },
    async putAnswer(code, sdp) {
      if (code !== active) throw new Error('pair_expired')
      answer = sdp
    },
    async getAnswer(code) {
      return code === active ? answer : null
    },
  }
}
