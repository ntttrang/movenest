import { asFamilyId } from '@movenest/shared'
import { json, getFamilyId, type ApiResult } from '../lib/http.js'
import type { FamilyRepository } from '../lib/repository.js'

interface FamilyRequest {
  /** Verified Cognito claim; never read the family from the URL or body. */
  familyId: string
  params: Record<string, string | undefined>
}
interface Deps {
  repo: FamilyRepository
}

export const handlers: Record<string, (req: FamilyRequest, deps: Deps) => Promise<ApiResult>> = {
  'GET /players': async (req, deps) => {
    const players = await deps.repo.listPlayers(asFamilyId(req.familyId))
    return json(200, { players })
  },
  'GET /sessions': async (req, deps) => {
    const sessions = await deps.repo.listSessions(asFamilyId(req.familyId))
    return json(200, { sessions })
  },
}

export { getFamilyId }
