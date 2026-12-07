import {
  appendRecordingFrame,
  createEmptyRecording,
  encodeRecording,
  type LandmarkPoint,
  type SkeletonRecording,
} from '@movenest/shared'

/**
 * Collects pose landmarks during a session at a capped sample rate / size.
 * Landmarks only — never video frames.
 */
export class RecordingBuffer {
  private recording: SkeletonRecording = createEmptyRecording()
  private originMs: number | null = null

  reset(): void {
    this.recording = createEmptyRecording()
    this.originMs = null
  }

  push(nowMs: number, poses: LandmarkPoint[][]): void {
    if (poses.length === 0) return
    if (this.originMs === null) this.originMs = nowMs
    const t = nowMs - this.originMs
    this.recording = appendRecordingFrame(this.recording, t, poses)
  }

  snapshot(): SkeletonRecording {
    return structuredClone(this.recording)
  }

  isEmpty(): boolean {
    return this.recording.frames.length === 0
  }

  encode(): string {
    return encodeRecording(this.recording)
  }
}
