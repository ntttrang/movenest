import { describe, expect, it, beforeEach } from 'vitest'
import { clearAtlasCache, createAtlas, type AtlasJson } from '../atlas'

function fakeImage(w = 256, h = 256): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  // happy-dom may not provide a 2d context; dimensions are enough for slicing stubs.
  c.getContext?.('2d')?.fillRect(0, 0, w, h)
  return c
}

const json: AtlasJson = {
  image: 'atlas.webp',
  frames: {
    dumpling: { x: 0, y: 0, w: 128, h: 128 },
    chili: { x: 128, y: 0, w: 128, h: 128 },
    'chili-angry': { x: 128, y: 0, w: 128, h: 128, aliasOf: 'chili' },
  },
  aliases: { 'dumpling-happy': 'dumpling' },
}

describe('atlas loader', () => {
  beforeEach(() => clearAtlasCache())

  it('parses frames and resolves aliases', async () => {
    const atlas = await createAtlas('/fake/atlas.webp', json, fakeImage(256, 128))
    expect(atlas.has('dumpling')).toBe(true)
    expect(atlas.has('chili-angry')).toBe(true)
    expect(atlas.has('dumpling-happy')).toBe(true)
    expect(atlas.get('chili-angry')).toMatchObject({ x: 128, y: 0 })
    expect(atlas.bitmap('dumpling')).toBeTruthy()
  })

  it('throws on a missing frame at create time via get', async () => {
    const atlas = await createAtlas('/fake/atlas.webp', json, fakeImage(256, 128))
    expect(() => atlas.get('nope')).toThrow(/missing frame/)
  })

  it('rejects manifests that list unknown aliases', async () => {
    const bad: AtlasJson = {
      image: 'x.webp',
      frames: { a: { x: 0, y: 0, w: 1, h: 1 } },
      aliases: { ghost: 'missing' },
    }
    await expect(createAtlas('/fake/bad.webp', bad, fakeImage(1, 1))).rejects.toThrow(/missing frame/)
  })
})
