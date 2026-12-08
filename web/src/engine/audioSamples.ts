import type { AudioBus, SfxName } from './audio'

type BusInternal = AudioBus & {
  ensureCtx(): AudioContext
  samples?: Map<string, AudioBuffer>
  musicSource?: AudioBufferSourceNode | null
  musicGain?: GainNode | null
  masterMusic?: number
}

/** Attach sample playback + looping music onto the shared AudioBus (lazy). */
export function attachSamplePlayback(bus: AudioBus): void {
  const b = bus as BusInternal
  if (!b.samples) b.samples = new Map()
  b.masterMusic = 0.18
  b.musicSource = null
  b.musicGain = null

  b.loadSamples = async (map: Record<string, string>) => {
    const ctx = b.ensureCtx()
    await Promise.all(
      Object.entries(map).map(async ([name, url]) => {
        try {
          const res = await fetch(url)
          if (!res.ok) return
          const decoded = await ctx.decodeAudioData((await res.arrayBuffer()).slice(0))
          b.samples!.set(name, decoded)
        } catch {
          /* synth fallback */
        }
      }),
    )
  }

  const origPlay = b.play.bind(b)
  b.play = (name: SfxName | string, opts?: { rate?: number }) => {
    if (b.isMuted()) return
    const sample = b.samples?.get(name)
    if (!sample) {
      origPlay(name as SfxName)
      return
    }
    const ctx = b.ensureCtx()
    if (ctx.state === 'suspended') void ctx.resume()
    const src = ctx.createBufferSource()
    src.buffer = sample
    src.playbackRate.value = opts?.rate ?? 1
    const g = ctx.createGain()
    g.gain.value = 0.7
    src.connect(g)
    g.connect(ctx.destination)
    src.start()
  }

  b.music = async (url: string) => {
    if (b.isMuted()) return
    const ctx = b.ensureCtx()
    try {
      const res = await fetch(url)
      if (!res.ok) return
      const buf = await ctx.decodeAudioData((await res.arrayBuffer()).slice(0))
      b.stopMusic?.()
      const src = ctx.createBufferSource()
      src.buffer = buf
      src.loop = true
      const g = ctx.createGain()
      g.gain.value = b.masterMusic ?? 0.18
      src.connect(g)
      g.connect(ctx.destination)
      src.start()
      b.musicSource = src
      b.musicGain = g
    } catch {
      /* optional */
    }
  }

  b.stopMusic = () => {
    try {
      b.musicSource?.stop()
    } catch {
      /* already stopped */
    }
    b.musicSource = null
    b.musicGain = null
  }

  const origSpeak = b.speak.bind(b)
  b.speak = (phrase: string) => {
    if (b.musicGain && !b.isMuted()) {
      const ctx = b.ensureCtx()
      const g = b.musicGain.gain
      const master = b.masterMusic ?? 0.18
      g.cancelScheduledValues(ctx.currentTime)
      g.setValueAtTime(g.value, ctx.currentTime)
      g.linearRampToValueAtTime(master * 0.25, ctx.currentTime + 0.05)
      window.setTimeout(() => {
        if (!b.musicGain || b.isMuted()) return
        const t = b.ensureCtx().currentTime
        b.musicGain.gain.cancelScheduledValues(t)
        b.musicGain.gain.linearRampToValueAtTime(master, t + 0.2)
      }, Math.min(2500, 400 + phrase.length * 60))
    }
    origSpeak(phrase)
  }

  const origSetMuted = b.setMuted.bind(b)
  b.setMuted = (muted: boolean) => {
    origSetMuted(muted)
    if (muted) b.stopMusic?.()
    else if (b.musicGain) b.musicGain.gain.value = b.masterMusic ?? 0.18
  }
}
