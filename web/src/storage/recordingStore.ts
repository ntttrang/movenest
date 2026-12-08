import {
  MAX_RECORDING_BYTES,
  decodeAnyRecording,
  type SkeletonRecording,
  type SlotRecording,
} from '@movenest/shared'
import type { TokenProvider } from './ApiSessionStore'
import { gunzipToString, gzipString } from './gzip'

export interface RecordingStore {
  /** Persist a recording for later replay (local) and/or S3 upload (cloud). */
  save(sessionId: string, recording: SkeletonRecording | SlotRecording): Promise<void>
  get(sessionId: string): Promise<SkeletonRecording | SlotRecording | null>
}

const LOCAL_PREFIX = 'movenest.recording.'

/** Guest mode: keep compact JSON in localStorage; replay works offline. */
export class LocalRecordingStore implements RecordingStore {
  async save(sessionId: string, recording: SkeletonRecording | SlotRecording): Promise<void> {
    try {
      localStorage.setItem(`${LOCAL_PREFIX}${sessionId}`, JSON.stringify(recording))
    } catch {
      // Quota exceeded — drop silently so play still works.
    }
  }

  async get(sessionId: string): Promise<SkeletonRecording | SlotRecording | null> {
    try {
      const raw = localStorage.getItem(`${LOCAL_PREFIX}${sessionId}`)
      if (!raw) return null
      return decodeAnyRecording(raw)
    } catch {
      return null
    }
  }
}

interface UploadUrlResponse {
  uploadUrl: string
  recordingKey: string
  uploadHeaders: Record<string, string>
  maxBytes: number
}

interface DownloadUrlResponse {
  downloadUrl: string
  recordingKey: string
}

/**
 * Signed-in mode: upload gzipped landmarks via a family-scoped presigned PUT,
 * and download via a presigned GET for History replay.
 */
export class ApiRecordingStore implements RecordingStore {
  private readonly local = new LocalRecordingStore()

  constructor(
    private readonly baseUrl: string,
    private readonly getToken: TokenProvider,
  ) {}

  private async headers(): Promise<HeadersInit> {
    const token = await this.getToken()
    if (!token) throw new Error('Not signed in')
    return {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    }
  }

  async save(sessionId: string, recording: SkeletonRecording | SlotRecording): Promise<void> {
    // Keep a local copy so replay works in this browser even before S3 round-trip.
    await this.local.save(sessionId, recording)

    const res = await fetch(`${this.baseUrl}/sessions/${sessionId}/recording-url`, {
      method: 'POST',
      headers: await this.headers(),
    })
    if (!res.ok) {
      throw new Error(`recording URL failed: ${res.status}`)
    }
    const body = (await res.json()) as UploadUrlResponse
    const gz = await gzipString(JSON.stringify(recording))
    const maxBytes = body.maxBytes ?? MAX_RECORDING_BYTES
    if (gz.byteLength > maxBytes) {
      throw new Error(`recording too large (${gz.byteLength} > ${maxBytes})`)
    }
    const put = await fetch(body.uploadUrl, {
      method: 'PUT',
      headers: {
        'content-type': body.uploadHeaders['content-type'] ?? 'application/json',
        'content-encoding': body.uploadHeaders['content-encoding'] ?? 'gzip',
      },
      body: gz.buffer.slice(gz.byteOffset, gz.byteOffset + gz.byteLength) as ArrayBuffer,
    })
    if (!put.ok) {
      throw new Error(`recording upload failed: ${put.status}`)
    }
  }

  async get(sessionId: string): Promise<SkeletonRecording | SlotRecording | null> {
    const cached = await this.local.get(sessionId)
    if (cached) return cached

    const res = await fetch(`${this.baseUrl}/sessions/${sessionId}/recording-url`, {
      headers: await this.headers(),
    })
    if (res.status === 404) return null
    if (!res.ok) throw new Error(`recording download URL failed: ${res.status}`)
    const body = (await res.json()) as DownloadUrlResponse
    const file = await fetch(body.downloadUrl)
    if (!file.ok) return null
    const bytes = new Uint8Array(await file.arrayBuffer())
    const json = await gunzipToString(bytes)
    const recording = decodeAnyRecording(json)
    await this.local.save(sessionId, recording)
    return recording
  }
}
