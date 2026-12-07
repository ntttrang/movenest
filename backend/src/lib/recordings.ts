import type { FamilyId, SessionId } from '@movenest/shared'

export const RECORDING_URL_TTL_SECONDS = 300
export const RECORDING_UPLOAD_HEADERS = {
  'content-type': 'application/json',
  'content-encoding': 'gzip',
}

/** The only recordings key shape; IAM limits both Lambdas to `families/*`. */
export function recordingKey(familyId: FamilyId, sessionId: SessionId): string {
  return `families/${familyId}/sessions/${sessionId}.json.gz`
}
