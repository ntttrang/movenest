/**
 * Dumpling Catch art facade over the Kenney atlas.
 * Procedural `r.sprite` fallback remains in render/sprites.ts when art is null.
 */
import {
  markArtReady,
  peekGameAssets,
  preloadGameAssets,
  type LoadedGameAssets,
} from '../../../assets/gameAssets'

export type DumplingSpriteId =
  | 'bao-idle'
  | 'bao-throw'
  | 'bao-cheer'
  | 'bao-oops'
  | 'basket-idle'
  | 'basket-squash'
  | 'dumpling'
  | 'dumpling-surprised'
  | 'dumpling-happy'
  | 'dumpling-gold'
  | 'chili'
  | 'chili-angry'
  | 'steam'
  | 'sparkle'
  | 'chili-spark'
  | 'mitt-kip'
  | 'mitt-pia'
  | 'bg-frame'

export type DumplingArt = Record<DumplingSpriteId, CanvasImageSource>

export const DUMPLING_SPRITE_IDS: DumplingSpriteId[] = [
  'bao-idle',
  'bao-throw',
  'bao-cheer',
  'bao-oops',
  'basket-idle',
  'basket-squash',
  'dumpling',
  'dumpling-surprised',
  'dumpling-happy',
  'dumpling-gold',
  'chili',
  'chili-angry',
  'steam',
  'sparkle',
  'chili-spark',
  'mitt-kip',
  'mitt-pia',
  'bg-frame',
]

const ATLAS_IDS: DumplingSpriteId[] = [
  'bao-idle',
  'bao-throw',
  'bao-cheer',
  'bao-oops',
  'basket-idle',
  'basket-squash',
  'dumpling',
  'dumpling-surprised',
  'dumpling-happy',
  'dumpling-gold',
  'chili',
  'chili-angry',
  'mitt-kip',
  'mitt-pia',
]

const PARTICLE_IDS: DumplingSpriteId[] = ['steam', 'sparkle', 'chili-spark']

/** Match former SVG raster sizes so scale:1 draws stay on-model. */
const DISPLAY_PX: Partial<Record<DumplingSpriteId, number>> = {
  'bao-idle': 96,
  'bao-throw': 96,
  'bao-cheer': 96,
  'bao-oops': 96,
  'basket-idle': 120,
  'basket-squash': 120,
  dumpling: 96,
  'dumpling-surprised': 96,
  'dumpling-happy': 96,
  'dumpling-gold': 96,
  chili: 96,
  'chili-angry': 96,
  steam: 64,
  sparkle: 48,
  'chili-spark': 48,
  'mitt-kip': 48,
  'mitt-pia': 48,
}

let cached: DumplingArt | null = null
let pack: LoadedGameAssets | null = null

function resizeTo(src: CanvasImageSource, size: number): CanvasImageSource {
  const c = document.createElement('canvas')
  c.width = size
  c.height = size
  const ctx = c.getContext('2d')
  if (ctx) ctx.drawImage(src, 0, 0, size, size)
  return c
}

function buildArt(assets: LoadedGameAssets): DumplingArt {
  const out = {} as DumplingArt
  for (const id of ATLAS_IDS) {
    if (!assets.atlas.has(id)) throw new Error(`Dumpling atlas missing "${id}"`)
    const px = DISPLAY_PX[id] ?? 96
    out[id] = resizeTo(assets.atlas.bitmap(id), px)
  }
  for (const id of PARTICLE_IDS) {
    const src = assets.particles.has(id) ? assets.particles : assets.atlas
    if (!src.has(id)) throw new Error(`Dumpling particles missing "${id}"`)
    const px = DISPLAY_PX[id] ?? 64
    out[id] = resizeTo(src.bitmap(id), px)
  }
  if (!assets.bg) throw new Error('Dumpling background missing')
  out['bg-frame'] = assets.bg
  return out
}

export async function loadDumplingArt(_dpr = 1): Promise<DumplingArt | null> {
  if (cached) return cached
  try {
    pack = await preloadGameAssets('dumpling')
    cached = buildArt(pack)
    markArtReady(typeof document !== 'undefined' ? document.querySelector('#stage') : null, true)
    return cached
  } catch (err) {
    console.warn('[dumpling] Kenney art failed; using procedural sprites', err)
    return null
  }
}

export function peekDumplingArt(): DumplingArt | null {
  if (cached) return cached
  const assets = peekGameAssets('dumpling')
  if (!assets) return null
  try {
    pack = assets
    cached = buildArt(assets)
    return cached
  } catch {
    return null
  }
}

export function peekDumplingAssets(): LoadedGameAssets | null {
  return pack ?? peekGameAssets('dumpling')
}

/** Test helper — reset caches between unit tests. */
export function resetDumplingArtForTests(): void {
  cached = null
  pack = null
}
