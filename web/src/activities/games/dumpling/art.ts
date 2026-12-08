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

let cached: DumplingArt | null = null
let pack: LoadedGameAssets | null = null

function buildArt(assets: LoadedGameAssets): DumplingArt {
  const out = {} as DumplingArt
  for (const id of ATLAS_IDS) {
    if (!assets.atlas.has(id)) throw new Error(`Dumpling atlas missing "${id}"`)
    out[id] = assets.atlas.bitmap(id)
  }
  for (const id of PARTICLE_IDS) {
    const src = assets.particles.has(id) ? assets.particles : assets.atlas
    if (!src.has(id)) throw new Error(`Dumpling particles missing "${id}"`)
    out[id] = src.bitmap(id)
  }
  if (!assets.bg) throw new Error('Dumpling background missing')
  out['bg-frame'] = assets.bg
  return out
}

export async function loadDumplingArt(_dpr = 1): Promise<DumplingArt> {
  if (cached) return cached
  pack = await preloadGameAssets('dumpling')
  cached = buildArt(pack)
  markArtReady(typeof document !== 'undefined' ? document.querySelector('#stage') : null, true)
  return cached
}

export function peekDumplingArt(): DumplingArt | null {
  if (cached) return cached
  const assets = peekGameAssets('dumpling')
  if (!assets) return null
  pack = assets
  cached = buildArt(assets)
  return cached
}

export function peekDumplingAssets(): LoadedGameAssets | null {
  return pack ?? peekGameAssets('dumpling')
}

/** Test helper — reset caches between unit tests. */
export function resetDumplingArtForTests(): void {
  cached = null
  pack = null
}
