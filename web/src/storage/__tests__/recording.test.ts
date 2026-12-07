import {
  createEmptyRecording,
  encodeRecording,
  decodeRecording,
  packPose,
} from '@movenest/shared'
import { describe, expect, it } from 'vitest'
import { gunzipToString, gzipString } from '../gzip'
import { LocalRecordingStore } from '../recordingStore'
import { RecordingBuffer } from '../recordingBuffer'

describe('recording buffer + gzip', () => {
  it('captures sampled frames and round-trips through gzip', async () => {
    const buffer = new RecordingBuffer()
    const pose = Array.from({ length: 33 }, (_, i) => ({
      x: i / 33,
      y: 0.5,
      visibility: 1,
    }))
    buffer.push(0, [pose])
    buffer.push(50, [pose]) // dropped by 10 Hz sampler
    buffer.push(120, [pose])
    expect(buffer.isEmpty()).toBe(false)
    expect(buffer.snapshot().frames).toHaveLength(2)

    const gz = await gzipString(buffer.encode())
    expect(gz.byteLength).toBeGreaterThan(20)
    const raw = await gunzipToString(gz)
    const decoded = decodeRecording(raw)
    expect(decoded.frames).toHaveLength(2)
    expect(decoded.frames[0]!.poses[0]).toEqual(packPose(pose))
  })

  it('stores and loads guest recordings locally', async () => {
    const store = new LocalRecordingStore()
    const recording = createEmptyRecording()
    recording.frames.push({ t: 0, poses: [packPose([{ x: 0.1, y: 0.2, visibility: 1 }])] })
    await store.save('sess-1', recording)
    const loaded = await store.get('sess-1')
    expect(loaded).toEqual(decodeRecording(encodeRecording(recording)))
  })
})
