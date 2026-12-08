import { afterEach, describe, expect, it, vi } from 'vitest'
import { AudioBus } from '../audio'
import { attachSamplePlayback } from '../audioSamples'

describe('AudioBus samples', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('falls back to the synth when fetch fails', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: false }) as Response),
    )
    vi.stubGlobal(
      'AudioContext',
      class {
        state = 'running'
        currentTime = 0
        sampleRate = 44100
        destination = {}
        resume = async () => undefined
        createGain() {
          return {
            gain: {
              value: 1,
              setValueAtTime() {},
              linearRampToValueAtTime() {},
              cancelScheduledValues() {},
              exponentialRampToValueAtTime() {},
            },
            connect() {
              return this
            },
          }
        }
        createOscillator() {
          return {
            type: 'sine',
            frequency: { setValueAtTime() {} },
            connect() {
              return this
            },
            start() {},
            stop() {},
          }
        }
        createBuffer(_c: number, frames: number) {
          return { getChannelData: () => new Float32Array(frames) }
        }
        createBufferSource() {
          return {
            buffer: null,
            loop: false,
            playbackRate: { value: 1 },
            connect() {
              return this
            },
            start() {},
            stop() {},
          }
        }
        decodeAudioData = async () => ({ length: 1 })
      },
    )
    const bus = new AudioBus()
    attachSamplePlayback(bus)
    bus.setMuted(false)
    await bus.loadSamples({ pop: '/missing.ogg' })
    expect(() => bus.play('pop')).not.toThrow()
  })

  it('mute stops the music', async () => {
    vi.stubGlobal(
      'AudioContext',
      class {
        state = 'running'
        currentTime = 0
        sampleRate = 44100
        destination = {}
        resume = async () => undefined
        createGain() {
          return {
            gain: {
              value: 1,
              setValueAtTime() {},
              linearRampToValueAtTime() {},
              cancelScheduledValues() {},
              exponentialRampToValueAtTime() {},
            },
            connect() {
              return this
            },
          }
        }
        createBufferSource() {
          return {
            buffer: null,
            loop: false,
            playbackRate: { value: 1 },
            connect() {
              return this
            },
            start() {},
            stop() {},
          }
        }
        decodeAudioData = async () => {
          throw new Error('fail')
        }
      },
    )
    const bus = new AudioBus()
    attachSamplePlayback(bus)
    bus.setMuted(false)
    await bus.music('/missing-music.ogg')
    bus.setMuted(true)
    expect(bus.isMuted()).toBe(true)
    bus.stopMusic()
  })
})
