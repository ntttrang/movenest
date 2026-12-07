import type { MatchRecord } from '@movenest/shared'

const KEY = 'movenest.matches'

/** Guest-mode Nest Party history. Signed-in families also POST /matches. */
export function saveLocalMatch(match: MatchRecord): void {
  const all = listLocalMatches().filter((m) => m.id !== match.id)
  all.unshift(match)
  localStorage.setItem(KEY, JSON.stringify(all.slice(0, 30)))
}

export function listLocalMatches(): MatchRecord[] {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as MatchRecord[]
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}
