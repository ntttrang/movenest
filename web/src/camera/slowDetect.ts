import { parseFixtureCameraParam } from './fixtureQuery'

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
