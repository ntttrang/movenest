import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { DUMPLING_SPRITE_IDS } from '../dumpling/art'
import atlasJson from '../../../assets/kenney/dumpling/atlas.json'
import particlesJson from '../../../assets/kenney/shared/particles.json'

/** Keep in sync with play/dumplingPreview.ts DUMPLING_SAMPLES (avoid importing that module in unit tests). */
const DUMPLING_SAMPLES: Record<string, string> = {
  pop: '/audio/dumpling/pop.ogg',
  plop: '/audio/dumpling/plop.ogg',
  hiss: '/audio/dumpling/hiss.ogg',
  sparkle: '/audio/dumpling/sparkle.ogg',
  tick: '/audio/dumpling/tick.ogg',
  cheer: '/audio/dumpling/cheer.ogg',
  start: '/audio/dumpling/start.ogg',
  tap: '/audio/dumpling/tap.ogg',
}

const ROOT = join(process.cwd())

describe('dumpling Kenney art', () => {
  it('defines every sprite id the game draws', () => {
    const required = [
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
    expect([...DUMPLING_SPRITE_IDS].sort()).toEqual([...required].sort())
  })

  it('has every drawable sprite in the atlas or particles sheet', () => {
    const atlasIds = new Set([
      ...Object.keys(atlasJson.frames),
      ...Object.keys(atlasJson.aliases ?? {}),
    ])
    const particleIds = new Set(Object.keys(particlesJson.frames))
    for (const id of DUMPLING_SPRITE_IDS) {
      if (id === 'bg-frame') continue
      if (id === 'steam' || id === 'sparkle' || id === 'chili-spark') {
        expect(particleIds.has(id) || atlasIds.has(id)).toBe(true)
        continue
      }
      expect(atlasIds.has(id)).toBe(true)
    }
  })

  it('maps every sfx name to a committed audio file', () => {
    for (const [name, url] of Object.entries(DUMPLING_SAMPLES)) {
      expect(url.startsWith('/audio/dumpling/')).toBe(true)
      const file = join(ROOT, 'public', url.replace(/^\//, ''))
      const buf = readFileSync(file)
      expect(buf.byteLength, name).toBeGreaterThan(100)
    }
    // Music loop stays the hand-authored night-market track.
    const music = readFileSync(join(ROOT, 'public/audio/dumpling/night-market.ogg'))
    expect(music.byteLength).toBeGreaterThan(1000)
  })

  it('keeps the dumpling atlas under the per-game budget', () => {
    const atlas = readFileSync(join(ROOT, 'src/assets/kenney/dumpling/atlas.webp'))
    expect(atlas.byteLength / 1024).toBeLessThanOrEqual(40)
    const bg = readFileSync(join(ROOT, 'src/assets/kenney/dumpling/bg.webp'))
    expect(bg.byteLength / 1024).toBeLessThanOrEqual(60)
  })
})
