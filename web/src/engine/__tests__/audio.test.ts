import { afterEach, describe, expect, it, vi } from 'vitest'
import { AudioBus } from '../audio'

class FakeAudioContext {
  state: AudioContextState = 'suspended'
  sampleRate = 48_000
  destination = {} as AudioDestinationNode
  currentTime = 0
  resumeCalls = 0

  resume(): Promise<void> {
    this.resumeCalls += 1
    // Never settles — mirrors autoplay-blocked AudioContext.resume().
    return new Promise(() => {})
  }

  createOscillator(): OscillatorNode {
    return {
      type: 'sine',
      frequency: { setValueAtTime: vi.fn() },
      connect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
    } as unknown as OscillatorNode
  }

  createGain(): GainNode {
    return {
      gain: {
        setValueAtTime: vi.fn(),
        exponentialRampToValueAtTime: vi.fn(),
      },
      connect: vi.fn(),
    } as unknown as GainNode
  }

  createBuffer(): AudioBuffer {
    return {
      getChannelData: () => new Float32Array(8),
    } as unknown as AudioBuffer
  }

  createBufferSource(): AudioBufferSourceNode {
    return {
      buffer: null,
      connect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
    } as unknown as AudioBufferSourceNode
  }
}

describe('AudioBus.resume', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it('does not hang when AudioContext.resume never settles', async () => {
    const fake = new FakeAudioContext()
    vi.stubGlobal(
      'AudioContext',
      class {
        constructor() {
          return fake
        }
      },
    )
    vi.useFakeTimers()
    const bus = new AudioBus()
    const pending = bus.resume()
    await vi.advanceTimersByTimeAsync(100)
    await expect(pending).resolves.toBeUndefined()
    expect(fake.resumeCalls).toBe(1)
    expect(fake.state).toBe('suspended')
  })
})
