import type { FamilyId, SessionId } from '@movenest/shared'
import { MAX_RECORDING_BYTES } from '@movenest/shared'

export { MAX_RECORDING_BYTES }

export const RECORDING_URL_TTL_SECONDS = 300
export const RECORDING_UPLOAD_HEADERS = {
  'content-type': 'application/json',
  'content-encoding': 'gzip',
} as const

export const RECORDING_CONTENT_TYPE = RECORDING_UPLOAD_HEADERS['content-type']
export const RECORDING_CONTENT_ENCODING = RECORDING_UPLOAD_HEADERS['content-encoding']

/** The only recordings key shape; IAM limits both Lambdas to `families/*`. */
export function recordingKey(familyId: FamilyId, sessionId: SessionId): string {
  return `families/${familyId}/sessions/${sessionId}.json.gz`
}

/** True when the key is exactly the owner-scoped path for this family/session. */
export function isOwnedRecordingKey(
  familyId: FamilyId,
  sessionId: SessionId,
  key: string,
): boolean {
  return key === recordingKey(familyId, sessionId)
}

/** Reject anything that is not under the caller's family prefix. */
export function assertOwnedRecordingKey(familyId: FamilyId, key: string): void {
  const prefix = `families/${familyId}/sessions/`
  if (!key.startsWith(prefix) || !key.endsWith('.json.gz') || key.includes('..')) {
    throw new Error(`recording key escapes family scope: ${key}`)
  }
}
