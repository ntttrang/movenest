export function persist(session: { id: string } | null): string {
  return session.id
}
