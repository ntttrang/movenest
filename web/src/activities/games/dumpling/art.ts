/**
 * Hand-made Mid-Autumn night-market SVG art for Dumpling Catch.
 * Original work © MoveNest contributors, MIT license.
 */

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

export type DumplingArt = Record<DumplingSpriteId, ImageBitmap>

const OUT = '#2a1b3d'
const CREAM = '#fff1dc'
const GOLD = '#ffc857'
const RED = '#e5484d'
const BAMBOO = '#c8a15a'
const INDIGO = '#1d1838'
const TEAL = '#3dd6c6'
const ORANGE = '#ff8c5a'

function svg(w: number, h: number, body: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>`
}

function face(cx: number, cy: number, happy = true): string {
  const mouth = happy
    ? `<path d="M${cx - 6} ${cy + 6} Q${cx} ${cy + 12} ${cx + 6} ${cy + 6}" fill="none" stroke="${OUT}" stroke-width="2" stroke-linecap="round"/>`
    : `<path d="M${cx - 5} ${cy + 10} Q${cx} ${cy + 4} ${cx + 5} ${cy + 10}" fill="none" stroke="${OUT}" stroke-width="2"/>`
  return `
    <circle cx="${cx - 7}" cy="${cy}" r="2.5" fill="${OUT}"/>
    <circle cx="${cx + 7}" cy="${cy}" r="2.5" fill="${OUT}"/>
    <circle cx="${cx - 12}" cy="${cy + 4}" r="3.5" fill="#ffb4a8" opacity="0.7"/>
    <circle cx="${cx + 12}" cy="${cy + 4}" r="3.5" fill="#ffb4a8" opacity="0.7"/>
    ${mouth}`
}

export const DUMPLING_SVGS: Record<DumplingSpriteId, string> = {
  'bao-idle': svg(
    96,
    96,
    `<ellipse cx="48" cy="54" rx="34" ry="30" fill="${CREAM}" stroke="${OUT}" stroke-width="3"/>
     <ellipse cx="48" cy="40" rx="28" ry="22" fill="${CREAM}" stroke="${OUT}" stroke-width="3"/>
     <rect x="30" y="18" width="36" height="14" rx="4" fill="${ORANGE}" stroke="${OUT}" stroke-width="3"/>
     <rect x="42" y="8" width="12" height="12" rx="3" fill="${ORANGE}" stroke="${OUT}" stroke-width="2"/>
     ${face(48, 48)}
     <ellipse cx="28" cy="62" rx="8" ry="5" fill="${CREAM}" stroke="${OUT}" stroke-width="2"/>
     <ellipse cx="68" cy="62" rx="8" ry="5" fill="${CREAM}" stroke="${OUT}" stroke-width="2"/>`,
  ),
  'bao-throw': svg(
    96,
    96,
    `<ellipse cx="48" cy="54" rx="34" ry="30" fill="${CREAM}" stroke="${OUT}" stroke-width="3"/>
     <ellipse cx="48" cy="40" rx="28" ry="22" fill="${CREAM}" stroke="${OUT}" stroke-width="3"/>
     <rect x="30" y="18" width="36" height="14" rx="4" fill="${ORANGE}" stroke="${OUT}" stroke-width="3"/>
     ${face(48, 46)}
     <ellipse cx="18" cy="40" rx="10" ry="6" fill="${CREAM}" stroke="${OUT}" stroke-width="2" transform="rotate(-35 18 40)"/>
     <ellipse cx="78" cy="58" rx="8" ry="5" fill="${CREAM}" stroke="${OUT}" stroke-width="2"/>`,
  ),
  'bao-cheer': svg(
    96,
    96,
    `<ellipse cx="48" cy="54" rx="34" ry="30" fill="${CREAM}" stroke="${OUT}" stroke-width="3"/>
     <ellipse cx="48" cy="40" rx="28" ry="22" fill="${CREAM}" stroke="${OUT}" stroke-width="3"/>
     <rect x="30" y="18" width="36" height="14" rx="4" fill="${ORANGE}" stroke="${OUT}" stroke-width="3"/>
     ${face(48, 46, true)}
     <ellipse cx="20" cy="28" rx="9" ry="5" fill="${CREAM}" stroke="${OUT}" stroke-width="2" transform="rotate(-50 20 28)"/>
     <ellipse cx="76" cy="28" rx="9" ry="5" fill="${CREAM}" stroke="${OUT}" stroke-width="2" transform="rotate(50 76 28)"/>`,
  ),
  'bao-oops': svg(
    96,
    96,
    `<ellipse cx="48" cy="54" rx="34" ry="30" fill="${CREAM}" stroke="${OUT}" stroke-width="3"/>
     <ellipse cx="48" cy="40" rx="28" ry="22" fill="${CREAM}" stroke="${OUT}" stroke-width="3"/>
     <rect x="30" y="18" width="36" height="14" rx="4" fill="${ORANGE}" stroke="${OUT}" stroke-width="3"/>
     ${face(48, 48, false)}
     <ellipse cx="28" cy="66" rx="8" ry="5" fill="${CREAM}" stroke="${OUT}" stroke-width="2"/>
     <ellipse cx="68" cy="66" rx="8" ry="5" fill="${CREAM}" stroke="${OUT}" stroke-width="2"/>`,
  ),
  'basket-idle': svg(
    120,
    56,
    `<ellipse cx="60" cy="40" rx="52" ry="12" fill="#8b6914" stroke="${OUT}" stroke-width="3"/>
     <path d="M12 36 Q60 8 108 36" fill="${BAMBOO}" stroke="${OUT}" stroke-width="3"/>
     <path d="M20 34 Q60 16 100 34" fill="none" stroke="${OUT}" stroke-width="2" opacity="0.35"/>
     <ellipse cx="60" cy="36" rx="44" ry="8" fill="#e8c878" opacity="0.35"/>`,
  ),
  'basket-squash': svg(
    130,
    48,
    `<ellipse cx="65" cy="34" rx="58" ry="10" fill="#8b6914" stroke="${OUT}" stroke-width="3"/>
     <path d="M10 30 Q65 6 120 30" fill="${BAMBOO}" stroke="${OUT}" stroke-width="3"/>
     <ellipse cx="65" cy="30" rx="48" ry="7" fill="#e8c878" opacity="0.35"/>`,
  ),
  dumpling: svg(
    64,
    64,
    `<ellipse cx="32" cy="36" rx="22" ry="18" fill="${CREAM}" stroke="${OUT}" stroke-width="3"/>
     <path d="M18 28 Q32 14 46 28" fill="none" stroke="${OUT}" stroke-width="2"/>
     <path d="M22 30 Q32 22 42 30" fill="none" stroke="${OUT}" stroke-width="1.5" opacity="0.5"/>
     ${face(32, 36)}`,
  ),
  'dumpling-surprised': svg(
    64,
    64,
    `<ellipse cx="32" cy="36" rx="22" ry="18" fill="${CREAM}" stroke="${OUT}" stroke-width="3"/>
     <circle cx="24" cy="34" r="3.5" fill="${OUT}"/>
     <circle cx="40" cy="34" r="3.5" fill="${OUT}"/>
     <ellipse cx="32" cy="44" rx="4" ry="5" fill="${OUT}"/>
     <circle cx="18" cy="40" r="3.5" fill="#ffb4a8" opacity="0.7"/>
     <circle cx="46" cy="40" r="3.5" fill="#ffb4a8" opacity="0.7"/>`,
  ),
  'dumpling-happy': svg(
    64,
    64,
    `<ellipse cx="32" cy="36" rx="22" ry="18" fill="${CREAM}" stroke="${OUT}" stroke-width="3"/>
     ${face(32, 34, true)}
     <path d="M20 28 Q32 16 44 28" fill="none" stroke="${OUT}" stroke-width="2"/>`,
  ),
  'dumpling-gold': svg(
    64,
    64,
    `<ellipse cx="32" cy="36" rx="22" ry="18" fill="${GOLD}" stroke="${OUT}" stroke-width="3"/>
     <path d="M18 28 Q32 14 46 28" fill="none" stroke="${OUT}" stroke-width="2"/>
     ${face(32, 36)}
     <circle cx="12" cy="16" r="3" fill="#fff" opacity="0.9"/>
     <circle cx="52" cy="20" r="2.5" fill="#fff" opacity="0.85"/>
     <circle cx="48" cy="50" r="2" fill="#fff" opacity="0.75"/>`,
  ),
  chili: svg(
    48,
    64,
    `<path d="M24 12 C10 20 8 40 18 54 C22 48 28 48 32 54 C40 38 38 18 24 12Z" fill="${RED}" stroke="${OUT}" stroke-width="3"/>
     <path d="M24 12 C22 6 28 4 30 10" fill="#3d8b4f" stroke="${OUT}" stroke-width="2"/>
     <circle cx="18" cy="30" r="2" fill="${OUT}"/>
     <circle cx="28" cy="30" r="2" fill="${OUT}"/>
     <path d="M18 38 Q24 34 30 38" fill="none" stroke="${OUT}" stroke-width="2"/>`,
  ),
  'chili-angry': svg(
    48,
    64,
    `<path d="M24 12 C10 20 8 40 18 54 C22 48 28 48 32 54 C40 38 38 18 24 12Z" fill="#c0392b" stroke="${OUT}" stroke-width="3"/>
     <path d="M24 12 C22 6 28 4 30 10" fill="#3d8b4f" stroke="${OUT}" stroke-width="2"/>
     <path d="M14 28 L20 32" stroke="${OUT}" stroke-width="2"/>
     <path d="M34 28 L28 32" stroke="${OUT}" stroke-width="2"/>
     <path d="M18 42 Q24 36 30 42" fill="none" stroke="${OUT}" stroke-width="2"/>`,
  ),
  steam: svg(
    40,
    40,
    `<path d="M12 32 Q16 20 12 8" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round" opacity="0.6"/>
     <path d="M20 34 Q26 18 20 6" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round" opacity="0.55"/>
     <path d="M28 32 Q32 20 28 10" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" opacity="0.5"/>`,
  ),
  sparkle: svg(
    32,
    32,
    `<path d="M16 2 L18 14 L30 16 L18 18 L16 30 L14 18 L2 16 L14 14 Z" fill="${GOLD}" stroke="${OUT}" stroke-width="1.5"/>`,
  ),
  'chili-spark': svg(
    32,
    32,
    `<circle cx="16" cy="16" r="6" fill="${RED}" opacity="0.85"/>
     <circle cx="8" cy="10" r="3" fill="#ff8a80" opacity="0.7"/>
     <circle cx="24" cy="22" r="3" fill="#ff8a80" opacity="0.7"/>`,
  ),
  'mitt-kip': svg(
    40,
    40,
    `<ellipse cx="20" cy="22" rx="14" ry="12" fill="${TEAL}" stroke="${OUT}" stroke-width="2.5"/>
     <ellipse cx="20" cy="14" rx="8" ry="6" fill="${TEAL}" stroke="${OUT}" stroke-width="2"/>`,
  ),
  'mitt-pia': svg(
    40,
    40,
    `<ellipse cx="20" cy="22" rx="14" ry="12" fill="${ORANGE}" stroke="${OUT}" stroke-width="2.5"/>
     <ellipse cx="20" cy="14" rx="8" ry="6" fill="${ORANGE}" stroke="${OUT}" stroke-width="2"/>`,
  ),
  'bg-frame': svg(
    320,
    180,
    `<rect width="320" height="180" fill="${INDIGO}" opacity="0"/>
     <g opacity="0.95">
       <path d="M0 18 Q40 8 80 18 Q120 28 160 18 Q200 8 240 18 Q280 28 320 18" fill="none" stroke="#5a4060" stroke-width="2"/>
       <circle cx="40" cy="22" r="8" fill="${RED}" stroke="${OUT}" stroke-width="1.5"/>
       <circle cx="40" cy="22" r="3" fill="${GOLD}"/>
       <circle cx="100" cy="16" r="7" fill="${GOLD}" stroke="${OUT}" stroke-width="1.5"/>
       <circle cx="160" cy="22" r="8" fill="${RED}" stroke="${OUT}" stroke-width="1.5"/>
       <circle cx="220" cy="16" r="7" fill="${GOLD}" stroke="${OUT}" stroke-width="1.5"/>
       <circle cx="280" cy="22" r="8" fill="${RED}" stroke="${OUT}" stroke-width="1.5"/>
     </g>
     <rect x="0" y="150" width="320" height="30" fill="#3a2a1a" opacity="0.85"/>
     <rect x="0" y="148" width="320" height="6" fill="#5c4030"/>
     <rect x="0" y="0" width="320" height="180" fill="none" stroke="${INDIGO}" stroke-width="24" opacity="0.35"/>`,
  ),
}

export const DUMPLING_SPRITE_IDS = Object.keys(DUMPLING_SVGS) as DumplingSpriteId[]

async function rasterize(svgText: string, dpr: number): Promise<ImageBitmap> {
  const blob = new Blob([svgText], { type: 'image/svg+xml' })
  // Prefer createImageBitmap; fall back to HTMLImageElement for happy-dom tests.
  if (typeof createImageBitmap === 'function') {
    try {
      const bmp = await createImageBitmap(blob)
      if (dpr <= 1) return bmp
      // Re-raster at device pixel ratio via canvas when needed.
      const c = document.createElement('canvas')
      c.width = Math.round(bmp.width * dpr)
      c.height = Math.round(bmp.height * dpr)
      const ctx = c.getContext('2d')
      if (!ctx) return bmp
      ctx.drawImage(bmp, 0, 0, c.width, c.height)
      bmp.close?.()
      return await createImageBitmap(c)
    } catch {
      /* fall through */
    }
  }
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob)
    const img = new Image()
    img.onload = () => {
      URL.revokeObjectURL(url)
      resolve(img as unknown as ImageBitmap)
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('SVG rasterize failed'))
    }
    img.src = url
  })
}

let cached: DumplingArt | null = null
let cachedDpr = 0

export async function loadDumplingArt(dpr = 1): Promise<DumplingArt> {
  const scale = Math.max(1, Math.min(2, dpr))
  if (cached && cachedDpr === scale) return cached
  const entries = await Promise.all(
    DUMPLING_SPRITE_IDS.map(async (id) => [id, await rasterize(DUMPLING_SVGS[id], scale)] as const),
  )
  cached = Object.fromEntries(entries) as DumplingArt
  cachedDpr = scale
  return cached
}

export function peekDumplingArt(): DumplingArt | null {
  return cached
}
