import { asFamilyId, asSessionId } from '@movenest/shared'
import { describe, expect, it } from 'vitest'
import {
  assertOwnedRecordingKey,
  isOwnedRecordingKey,
  recordingKey,
} from './recordings.js'

describe('recordingKey scoping', () => {
  const family = asFamilyId('family-a')
  const session = asSessionId('01ARZ3NDEKTSV4RRFFQ69G5FAV')

  it('builds the canonical owner-scoped key', () => {
    expect(recordingKey(family, session)).toBe(
      'families/family-a/sessions/01ARZ3NDEKTSV4RRFFQ69G5FAV.json.gz',
    )
  })

  it('accepts only the exact family/session key', () => {
    const key = recordingKey(family, session)
    expect(isOwnedRecordingKey(family, session, key)).toBe(true)
    expect(isOwnedRecordingKey(family, session, 'families/family-b/sessions/x.json.gz')).toBe(false)
    expect(isOwnedRecordingKey(family, session, `families/${family}/sessions/other.json.gz`)).toBe(
      false,
    )
  })

  it('rejects keys that escape the family prefix', () => {
    expect(() => assertOwnedRecordingKey(family, 'families/family-b/sessions/x.json.gz')).toThrow(
      /family scope/,
    )
    expect(() =>
      assertOwnedRecordingKey(family, 'families/family-a/sessions/../family-b/x.json.gz'),
    ).toThrow(/family scope/)
    expect(() => assertOwnedRecordingKey(family, recordingKey(family, session))).not.toThrow()
  })
})
