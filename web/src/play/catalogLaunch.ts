/**
 * Lazy catalog launch helper — keeps async wait / generation guards out of the entry chunk.
 */
import type { CatalogApi } from './catalogSession'
import type { ActivityKey } from '@movenest/shared'

export interface CatalogLaunchOpts {
  gen: number
  isCurrent: (gen: number) => boolean
  key: ActivityKey
  slots: Array<{ slot: 0 | 1; playerId: any; name: string; color: string; kind: 'human' }>
  catchBot: boolean
  demoMode: boolean
  timeScale: number
  blockMs: number | null | undefined
  audioBus: {
    speak: (s: string) => void
    play: (s: string, o?: { rate?: number }) => void
    music: (url: string) => void
  }
  onReady: (api: CatalogApi) => void
  onAbort: () => void
  onFail: (err: unknown) => void
}

export async function runCatalogLaunch(opts: CatalogLaunchOpts): Promise<void> {
  try {
    if (!opts.isCurrent(opts.gen)) return
    const mod = await import('./catalogSession')
    if (!opts.isCurrent(opts.gen)) return

    const dumpling = opts.key === 'game:dumpling-catch'
    if (dumpling) {
      const { ensureDumplingAudio } = await import('./dumplingPreview')
      await ensureDumplingAudio()
      if (!opts.isCurrent(opts.gen)) return
    }

    const api = await mod.attachCatalog({
      key: opts.key,
      slots: opts.slots as any,
      seed: opts.catchBot ? 7 : undefined,
      skipIntro: opts.timeScale >= 4 || opts.catchBot || opts.demoMode,
      practiceMs: opts.catchBot || opts.demoMode ? 0 : undefined,
      introMs: opts.catchBot || opts.demoMode ? 0 : undefined,
      ...(opts.blockMs != null ? { blockMs: opts.blockMs } : {}),
      onEvent: (event) => {
        if (event.type === 'cue' && event.speak) opts.audioBus.speak(event.cue)
        if (event.type === 'sfx') opts.audioBus.play(event.sound, { rate: event.rate })
        if (dumpling && event.type === 'fx' && event.kind === 'spawn') {
          void import('./dumplingPreview').then((p) => opts.audioBus.music(p.DUMPLING_MUSIC))
        }
      },
    })

    if (!opts.isCurrent(opts.gen)) {
      api.abort()
      opts.onAbort()
      return
    }
    opts.onReady(api)
  } catch (err) {
    if (opts.isCurrent(opts.gen)) opts.onFail(err)
  }
}
