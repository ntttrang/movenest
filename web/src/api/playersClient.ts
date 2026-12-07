import type { Player } from '@movenest/shared'
import type { TokenProvider } from '../storage/ApiSessionStore'
import { CoachApiError } from './coachClient'

async function authHeaders(getToken: TokenProvider): Promise<HeadersInit> {
  const token = await getToken()
  if (!token) throw new CoachApiError('Not signed in', 401)
  return {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  }
}

export async function listPlayers(
  baseUrl: string,
  getToken: TokenProvider,
): Promise<Player[]> {
  const res = await fetch(`${baseUrl}/players`, {
    headers: await authHeaders(getToken),
  })
  if (!res.ok) throw new CoachApiError(`List players failed (${res.status})`, res.status)
  const data = (await res.json()) as { players: Player[] }
  return data.players
}

export async function createPlayer(
  baseUrl: string,
  getToken: TokenProvider,
  name: string,
  color?: string,
): Promise<Player> {
  const res = await fetch(`${baseUrl}/players`, {
    method: 'POST',
    headers: await authHeaders(getToken),
    body: JSON.stringify({ name, color }),
  })
  if (!res.ok) throw new CoachApiError(`Create player failed (${res.status})`, res.status)
  const data = (await res.json()) as { player: Player }
  return data.player
}

/** Ensure at least `minCount` family players exist (creates Player 1 / Player 2). */
export async function ensureDefaultPlayers(
  baseUrl: string,
  getToken: TokenProvider,
  minCount = 2,
): Promise<Player[]> {
  let players = await listPlayers(baseUrl, getToken)
  const defaults = [
    { name: 'Player 1', color: '#3dd6c6' },
    { name: 'Player 2', color: '#ff8c5a' },
  ]
  while (players.length < minCount) {
    const spec = defaults[players.length] ?? {
      name: `Player ${players.length + 1}`,
      color: '#a78bfa',
    }
    const created = await createPlayer(baseUrl, getToken, spec.name, spec.color)
    players = [...players, created]
  }
  return players
}
