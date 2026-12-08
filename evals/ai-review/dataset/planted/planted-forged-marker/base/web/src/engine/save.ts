export function sessionKey(session: { id: string } | null): string {
  if (!session) throw new Error('no session')
  return session.id
}
