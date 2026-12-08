import type { ImageDrawOpts, RendererLike } from '../engine/activity'
import type { Vec2 } from '../engine/types'

export interface AtlasFrame {
  x: number
  y: number
  w: number
  h: number
  aliasOf?: string
}

export interface AtlasJson {
  cell?: number
  cols?: number
  rows?: number
  image: string
  frames: Record<string, AtlasFrame>
  aliases?: Record<string, string>
}

export interface Atlas {
  readonly url: string
  readonly frames: Readonly<Record<string, AtlasFrame>>
  readonly image: CanvasImageSource
  /** Pre-sliced per-frame bitmaps (aliases share the target bitmap). */
  readonly bitmaps: Readonly<Record<string, CanvasImageSource>>
  draw(r: RendererLike, id: string, at: Vec2, opts?: ImageDrawOpts): void
  get(id: string): AtlasFrame
  bitmap(id: string): CanvasImageSource
  has(id: string): boolean
}

const cache = new Map<string, Promise<Atlas>>()
const peekCache = new Map<string, Atlas>()

function resolveFrameId(json: AtlasJson, id: string): string {
  if (json.frames[id] && !json.frames[id].aliasOf) return id
  const alias = json.frames[id]?.aliasOf ?? json.aliases?.[id]
  if (alias && json.frames[alias]) return alias
  if (json.frames[id]) return id
  throw new Error(`Atlas missing frame "${id}"`)
}

function resolveFrame(json: AtlasJson, id: string): AtlasFrame {
  const key = resolveFrameId(json, id)
  const frame = json.frames[key]
  if (!frame) throw new Error(`Atlas missing frame "${id}"`)
  return frame
}

async function sliceFrame(
  image: CanvasImageSource,
  frame: AtlasFrame,
): Promise<CanvasImageSource> {
  const c = document.createElement('canvas')
  c.width = frame.w
  c.height = frame.h
  const ctx = c.getContext('2d')
  if (!ctx) {
    // Test environments without canvas 2d still need a sized source.
    return c
  }
  try {
    ctx.drawImage(image, frame.x, frame.y, frame.w, frame.h, 0, 0, frame.w, frame.h)
  } catch {
    return c
  }
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(c)
    } catch {
      return c
    }
  }
  return c
}

export async function createAtlas(
  url: string,
  json: AtlasJson,
  image: CanvasImageSource,
): Promise<Atlas> {
  for (const id of Object.keys(json.frames)) resolveFrame(json, id)
  for (const id of Object.keys(json.aliases ?? {})) resolveFrame(json, id)

  const unique = new Map<string, Promise<CanvasImageSource>>()
  for (const [id, frame] of Object.entries(json.frames)) {
    if (frame.aliasOf) continue
    if (!unique.has(id)) unique.set(id, sliceFrame(image, frame))
  }
  const sliced = new Map<string, CanvasImageSource>()
  await Promise.all(
    [...unique.entries()].map(async ([id, p]) => {
      sliced.set(id, await p)
    }),
  )

  const bitmaps: Record<string, CanvasImageSource> = {}
  for (const id of Object.keys(json.frames)) {
    bitmaps[id] = sliced.get(resolveFrameId(json, id))!
  }
  for (const id of Object.keys(json.aliases ?? {})) {
    bitmaps[id] = sliced.get(resolveFrameId(json, id))!
  }

  const api: Atlas = {
    url,
    frames: json.frames,
    image,
    bitmaps,
    has(id) {
      try {
        resolveFrame(json, id)
        return true
      } catch {
        return false
      }
    },
    get(id) {
      return resolveFrame(json, id)
    },
    bitmap(id) {
      const bmp = bitmaps[id] ?? bitmaps[resolveFrameId(json, id)]
      if (!bmp) throw new Error(`Atlas missing bitmap "${id}"`)
      return bmp
    },
    draw(r, id, at, opts) {
      if (!r.image) return
      r.image(api.bitmap(id), at, opts)
    },
  }
  return api
}

/** Load an atlas image + JSON. Caches by image URL. Abortable via signal. */
export async function loadAtlas(
  imageUrl: string,
  json: AtlasJson,
  opts?: { signal?: AbortSignal },
): Promise<Atlas> {
  const hit = cache.get(imageUrl)
  if (hit) return hit

  const pending = (async () => {
    if (opts?.signal?.aborted) throw new DOMException('Aborted', 'AbortError')
    const img = await loadImage(imageUrl, opts?.signal)
    const atlas = await createAtlas(imageUrl, json, img)
    peekCache.set(imageUrl, atlas)
    return atlas
  })()

  cache.set(imageUrl, pending)
  try {
    return await pending
  } catch (err) {
    cache.delete(imageUrl)
    throw err
  }
}

export function peekAtlas(imageUrl: string): Atlas | null {
  return peekCache.get(imageUrl) ?? null
}

export function clearAtlasCache(): void {
  cache.clear()
  peekCache.clear()
}

function loadImage(url: string, signal?: AbortSignal): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    const onAbort = () => {
      img.src = ''
      reject(new DOMException('Aborted', 'AbortError'))
    }
    signal?.addEventListener('abort', onAbort, { once: true })
    img.onload = () => {
      signal?.removeEventListener('abort', onAbort)
      resolve(img)
    }
    img.onerror = () => {
      signal?.removeEventListener('abort', onAbort)
      reject(new Error(`Failed to load atlas image ${url}`))
    }
    img.src = url
  })
}
