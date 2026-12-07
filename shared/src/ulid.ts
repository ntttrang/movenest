const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'

/** Time-sortable ULID for session/job/player ids (idempotent PUT keys). */
export function ulid(nowMs = Date.now()): string {
  let time = nowMs
  let out = ''
  for (let i = 0; i < 10; i++) {
    out = CROCKFORD[time % 32] + out
    time = Math.floor(time / 32)
  }
  let rand = ''
  for (let i = 0; i < 16; i++) {
    rand += CROCKFORD[Math.floor(Math.random() * 32)]
  }
  return out + rand
}

/** Inclusive ULID lower bound for timestamps >= startMs (for BETWEEN queries). */
export function ulidLowerBound(startMs: number): string {
  let time = startMs
  let out = ''
  for (let i = 0; i < 10; i++) {
    out = CROCKFORD[time % 32] + out
    time = Math.floor(time / 32)
  }
  return out + '0000000000000000'
}

/** Exclusive ULID upper bound for timestamps < endMs. */
export function ulidUpperBound(endMs: number): string {
  return ulidLowerBound(endMs)
}
