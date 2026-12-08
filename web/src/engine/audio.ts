const MUTE_KEY = 'movenest.mute'

export type SfxName =
  | 'countdown'
  | 'rep'
  | 'pop'
  | 'clear'
  | 'hit'
  | 'hold'
  | 'fanfare'

/**
 * Zero-dependency Web Audio synthesizer + optional speechSynthesis.
 * Call `resume()` from a user gesture before the first sound.
 */
export class AudioBus {
  private ctx: AudioContext | null = null
  private muted = false
  private lastSpeech = ''
  private lastSpeechAt = 0

  constructor() {
    try {
      this.muted = localStorage.getItem(MUTE_KEY) === '1'
    } catch {
      this.muted = false
    }
  }

  isMuted(): boolean {
    return this.muted
  }

  setMuted(muted: boolean): void {
    this.muted = muted
    try {
      localStorage.setItem(MUTE_KEY, muted ? '1' : '0')
    } catch {
      /* ignore quota */
    }
    if (muted && typeof speechSynthesis !== 'undefined') {
      speechSynthesis.cancel()
    }
  }

  toggleMute(): boolean {
    this.setMuted(!this.muted)
    return this.muted
  }

  /**
   * Best-effort unlock. Never blocks forever — autoplay policies may leave
   * the context suspended until a later user gesture (`play()` still works).
   */
  async resume(): Promise<void> {
    const ctx = this.ensureCtx()
    if (ctx.state !== 'suspended') return
    try {
      await Promise.race([
        ctx.resume(),
        new Promise<void>((resolve) => {
          window.setTimeout(resolve, 80)
        }),
      ])
    } catch {
      /* ignore — next play()/gesture will retry */
    }
  }

  play(name: SfxName | string, _opts?: { rate?: number }): void {
    if (this.muted) return
    const ctx = this.ensureCtx()
    if (ctx.state === 'suspended') void ctx.resume()
    const t0 = ctx.currentTime
    const mapped =
      name === 'hiss' || name === 'plop'
        ? 'hit'
        : name === 'sparkle' || name === 'tick' || name === 'cheer'
          ? name === 'cheer'
            ? 'fanfare'
            : 'pop'
          : name
    switch (mapped) {
      case 'countdown':
        this.beep(ctx, t0, 660, 0.12, 0.2)
        break
      case 'rep':
        this.beep(ctx, t0, 880, 0.08, 0.18)
        this.beep(ctx, t0 + 0.08, 1175, 0.1, 0.15)
        break
      case 'pop':
        this.noiseBurst(ctx, t0, 0.05, 0.18)
        this.beep(ctx, t0, 1200, 0.05, 0.12)
        break
      case 'clear':
        this.beep(ctx, t0, 523, 0.07, 0.14)
        this.beep(ctx, t0 + 0.07, 784, 0.1, 0.14)
        break
      case 'hit':
        this.noiseBurst(ctx, t0, 0.12, 0.28)
        this.beep(ctx, t0, 140, 0.15, 0.25)
        break
      case 'hold':
        this.beep(ctx, t0, 698, 0.18, 0.12)
        break
      case 'fanfare':
        this.beep(ctx, t0, 523, 0.1, 0.15)
        this.beep(ctx, t0 + 0.12, 659, 0.1, 0.15)
        this.beep(ctx, t0 + 0.24, 784, 0.18, 0.18)
        break
    }
  }

  /** Optional sample loader — replaced when dumpling audio attaches. */
  async loadSamples(_map: Record<string, string>): Promise<void> {}

  async music(_url: string): Promise<void> {}

  stopMusic(): void {}

  /** Speak a short cue; coalesces identical phrases within 1.2s. */
  speak(phrase: string): void {
    if (this.muted || !phrase) return
    if (typeof speechSynthesis === 'undefined') return
    const now = Date.now()
    if (phrase === this.lastSpeech && now - this.lastSpeechAt < 1200) return
    this.lastSpeech = phrase
    this.lastSpeechAt = now
    speechSynthesis.cancel()
    const u = new SpeechSynthesisUtterance(phrase)
    u.rate = 1.05
    u.pitch = 1
    u.volume = 0.9
    speechSynthesis.speak(u)
  }

  ensureCtx(): AudioContext {
    if (!this.ctx) {
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext
      this.ctx = new AC()
    }
    return this.ctx
  }

  private beep(
    ctx: AudioContext,
    when: number,
    freq: number,
    dur: number,
    gain: number,
  ): void {
    const osc = ctx.createOscillator()
    const g = ctx.createGain()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(freq, when)
    g.gain.setValueAtTime(0.0001, when)
    g.gain.exponentialRampToValueAtTime(gain, when + 0.01)
    g.gain.exponentialRampToValueAtTime(0.0001, when + dur)
    osc.connect(g)
    g.connect(ctx.destination)
    osc.start(when)
    osc.stop(when + dur + 0.02)
  }

  private noiseBurst(
    ctx: AudioContext,
    when: number,
    dur: number,
    gain: number,
  ): void {
    const frames = Math.max(1, Math.floor(ctx.sampleRate * dur))
    const buffer = ctx.createBuffer(1, frames, ctx.sampleRate)
    const data = buffer.getChannelData(0)
    for (let i = 0; i < frames; i++) data[i] = Math.random() * 2 - 1
    const src = ctx.createBufferSource()
    src.buffer = buffer
    const g = ctx.createGain()
    g.gain.setValueAtTime(gain, when)
    g.gain.exponentialRampToValueAtTime(0.0001, when + dur)
    src.connect(g)
    g.connect(ctx.destination)
    src.start(when)
    src.stop(when + dur + 0.02)
  }
}

export const audioBus = new AudioBus()
