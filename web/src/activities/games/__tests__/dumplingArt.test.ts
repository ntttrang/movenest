import { describe, expect, it } from 'vitest'
import { DUMPLING_SPRITE_IDS, DUMPLING_SVGS } from '../dumpling/art'

describe('dumpling art', () => {
  it('defines every sprite id in the asset table', () => {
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
    expect(DUMPLING_SPRITE_IDS.sort()).toEqual([...required].sort())
  })

  it('parses each SVG in happy-dom', () => {
    for (const id of DUMPLING_SPRITE_IDS) {
      const svg = DUMPLING_SVGS[id]
      expect(svg).toContain('<svg')
      const doc = new DOMParser().parseFromString(svg, 'image/svg+xml')
      expect(doc.querySelector('parsererror')).toBeNull()
      expect(doc.documentElement.tagName.toLowerCase()).toBe('svg')
    }
  })
})
