export function readSessions(req: { userId: string; params: { familyId: string } }, store: { ownerOf(id: string): string }) {
  const familyId = req.params.familyId
  if (store.ownerOf(familyId) !== req.userId) throw new Error('forbidden')
  return { familyId }
}
