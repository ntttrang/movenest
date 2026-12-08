import { loadAtlas, peekAtlas, type Atlas, type AtlasJson } from './atlas'
import dumplingAtlasJson from './kenney/dumpling/atlas.json'
import particlesJson from './kenney/shared/particles.json'
import uiJson from './kenney/shared/ui.json'
import dumplingAtlasUrl from './kenney/dumpling/atlas.webp?url'
import dumplingBgUrl from './kenney/dumpling/bg.webp?url'
import particlesUrl from './kenney/shared/particles.webp?url'
import uiUrl from './kenney/shared/ui.webp?url'

/** Subset lives in public/ so Vite does not inline the woff2 into the JS chunk. */
const fontUrl = '/fonts/kenney-future-subset.woff2'

export type GameAssetKey = 'dumpling'

export interface GameAssetManifest {
  atlasUrl: string
  atlasJson: AtlasJson
  bgUrl?: string
  particlesUrl: string
  particlesJson: AtlasJson
  uiUrl: string
  uiJson: AtlasJson
  fontUrl: string
  fontFamily: string
  sfx: Record<string, string>
  music?: string
}

export interface LoadedGameAssets {
  key: GameAssetKey
  atlas: Atlas
  particles: Atlas
  ui: Atlas
  bg: CanvasImageSource | null
  fontFamily: string
}

const MANIFESTS: Record<GameAssetKey, GameAssetManifest> = {
  dumpling: {
    atlasUrl: dumplingAtlasUrl,
    atlasJson: dumplingAtlasJson as AtlasJson,
    bgUrl: dumplingBgUrl,
    particlesUrl,
    particlesJson: particlesJson as AtlasJson,
    uiUrl,
    uiJson: uiJson as AtlasJson,
    fontUrl,
    fontFamily: 'KenneyFuture',
    // Keep paths identical to play/dumplingAudio.ts DUMPLING_SAMPLES / MUSIC.
    sfx: {
      pop: '/audio/dumpling/pop.ogg',
      plop: '/audio/dumpling/plop.ogg',
      hiss: '/audio/dumpling/hiss.ogg',
      sparkle: '/audio/dumpling/sparkle.ogg',
      tick: '/audio/dumpling/tick.ogg',
      cheer: '/audio/dumpling/cheer.ogg',
      start: '/audio/dumpling/start.ogg',
      tap: '/audio/dumpling/tap.ogg',
    },
    music: '/audio/dumpling/night-market.ogg',
  },
}

const loading = new Map<GameAssetKey, Promise<LoadedGameAssets>>()
const loaded = new Map<GameAssetKey, LoadedGameAssets>()

async function loadBg(url: string, signal?: AbortSignal): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    const onAbort = () => reject(new DOMException('Aborted', 'AbortError'))
    signal?.addEventListener('abort', onAbort, { once: true })
    img.onload = () => {
      signal?.removeEventListener('abort', onAbort)
      resolve(img)
    }
    img.onerror = () => {
      signal?.removeEventListener('abort', onAbort)
      reject(new Error(`Failed to load background ${url}`))
    }
    img.src = url
  })
}

async function ensureFont(family: string, url: string): Promise<void> {
  if (typeof FontFace === 'undefined' || typeof document === 'undefined') return
  const existing = [...document.fonts].some((f) => f.family === family)
  if (existing) return
  try {
    const face = new FontFace(family, `url(${url})`)
    const loaded = face.load()
    const timed = new Promise<FontFace>((_resolve, reject) => {
      setTimeout(() => reject(new Error('font timeout')), 800)
    })
    await Promise.race([loaded, timed])
    document.fonts.add(face)
  } catch {
    // System font remains the fallback; never block game start.
  }
}

export function gameAssetManifest(key: GameAssetKey): GameAssetManifest {
  return MANIFESTS[key]
}

export async function preloadGameAssets(
  key: GameAssetKey,
  opts?: { signal?: AbortSignal },
): Promise<LoadedGameAssets> {
  const hit = loaded.get(key)
  if (hit) return hit
  const inflight = loading.get(key)
  if (inflight) return inflight

  const manifest = MANIFESTS[key]
  const pending = (async () => {
    // Font is best-effort and timed out inside ensureFont — do not gate gameplay on it.
    void ensureFont(manifest.fontFamily, manifest.fontUrl)
    const [atlas, particles, ui, bg] = await Promise.all([
      loadAtlas(manifest.atlasUrl, manifest.atlasJson, opts),
      loadAtlas(manifest.particlesUrl, manifest.particlesJson, opts),
      loadAtlas(manifest.uiUrl, manifest.uiJson, opts),
      manifest.bgUrl ? loadBg(manifest.bgUrl, opts?.signal) : Promise.resolve(null),
    ])
    const pack: LoadedGameAssets = {
      key,
      atlas,
      particles,
      ui,
      bg,
      fontFamily: manifest.fontFamily,
    }
    loaded.set(key, pack)
    return pack
  })()

  loading.set(key, pending)
  try {
    return await pending
  } catch (err) {
    loading.delete(key)
    throw err
  }
}

export function peekGameAssets(key: GameAssetKey): LoadedGameAssets | null {
  return loaded.get(key) ?? null
}

export function peekGameAtlas(key: GameAssetKey): Atlas | null {
  const pack = loaded.get(key)
  if (pack) return pack.atlas
  const manifest = MANIFESTS[key]
  return peekAtlas(manifest.atlasUrl)
}

/** Mark the play stage ready once Kenney art has resolved (e2e hook). */
export function markArtReady(el: Element | null, ready: boolean): void {
  if (!el) return
  if (ready) el.setAttribute('data-art-ready', '1')
  else el.removeAttribute('data-art-ready')
}
