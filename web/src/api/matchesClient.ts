import type { MatchRecord } from '@movenest/shared'

/** Signed-in Nest Party save. Guest mode keeps matches locally instead. */
export async function postMatch(
  baseUrl: string,
  token: string,
  match: MatchRecord,
): Promise<void> {
  const res = await fetch(`${baseUrl.replace(/\/$/, '')}/matches`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(match),
  })
  if (!res.ok) {
    throw new Error(`match save failed (${res.status})`)
  }
}
