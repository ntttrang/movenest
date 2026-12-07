/** Asia/Saigon is a fixed UTC+7 offset with no daylight saving time. */
const SAIGON_OFFSET_MS = 7 * 60 * 60 * 1000
export const DAY_MS = 24 * 60 * 60 * 1000

/** Calendar day (yyyy-mm-dd) in Asia/Saigon. */
export function saigonDay(nowMs: number): string {
  return new Date(nowMs + SAIGON_OFFSET_MS).toISOString().slice(0, 10)
}

/** Epoch ms of Monday 00:00 Asia/Saigon for the week containing nowMs. */
export function saigonWeekStartMs(nowMs: number): number {
  const local = new Date(nowMs + SAIGON_OFFSET_MS)
  const daysSinceMonday = (local.getUTCDay() + 6) % 7
  const localMidnight = Date.UTC(
    local.getUTCFullYear(),
    local.getUTCMonth(),
    local.getUTCDate(),
  )
  return localMidnight - daysSinceMonday * DAY_MS - SAIGON_OFFSET_MS
}
