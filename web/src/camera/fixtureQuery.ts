/** Parse `?camera=fixture:<name>` from a search string. Kept out of the fixture chunk so the entry does not pull skeleton recordings. */
export function parseFixtureCameraParam(
  search: string = typeof location !== 'undefined' ? location.search : '',
): string | null {
  const raw = new URLSearchParams(search).get('camera')
  if (!raw?.startsWith('fixture:')) return null
  const name = raw.slice('fixture:'.length).trim()
  return name || null
}

/**
 * Short workout blocks for tests. Honored only together with `?camera=fixture:*`.
 * A real visit never shortens blocks, even if `blockMs` is present.
 */
export function parseFixtureBlockMs(
  search: string = typeof location !== 'undefined' ? location.search : '',
): number | null {
  const params = new URLSearchParams(search)
  const camera = params.get('camera') ?? ''
  if (!camera.startsWith('fixture:')) return null
  const raw = params.get('blockMs')
  if (raw == null || raw === '') return null
  const n = Number(raw)
  if (!Number.isFinite(n) || n < 200 || n > 120_000) return null
  return Math.round(n)
}

/** Parse `?timeScale=` (default 1, capped at 32). */
export function parseTimeScale(
  search: string = typeof location !== 'undefined' ? location.search : '',
): number {
  const raw = new URLSearchParams(search).get('timeScale')
  if (raw == null || raw === '') return 1
  const n = Number(raw)
  if (!Number.isFinite(n) || n <= 0) return 1
  return Math.min(32, n)
}

/**
 * Fixture-only Phone Cam QR preview. Honored only with `?camera=fixture:*` so a
 * real visit never skips Cognito. Used by Playwright to assert the QR is visible.
 */
export function parseFixturePhoneQr(
  search: string = typeof location !== 'undefined' ? location.search : '',
): boolean {
  if (!parseFixtureCameraParam(search)) return false
  return new URLSearchParams(search).get('phoneQr') === '1'
}

/**
 * Fixture-only simulated detect latency (ms). Used to prove the render loop
 * still hits ≥55 fps when inference is slow (`?slowDetect=150`).
 */
export function parseSlowDetectMs(
  search: string = typeof location !== 'undefined' ? location.search : '',
): number | null {
  if (!parseFixtureCameraParam(search)) return null
  const raw = new URLSearchParams(search).get('slowDetect')
  if (raw == null || raw === '') return null
  const n = Number(raw)
  if (!Number.isFinite(n) || n < 0 || n > 2000) return null
  return Math.round(n)
}
