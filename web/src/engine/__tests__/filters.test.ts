import { describe, expect, it } from 'vitest'
import { OneEuroFilter1D } from '../filters'

describe('OneEuroFilter1D', () => {
  it('passes the first sample through and damps a spike', () => {
    const f = new OneEuroFilter1D()
    expect(f.filter(0, 0.5)).toBeCloseTo(0.5, 5)
    const spiked = f.filter(16, 0.9)
    expect(spiked).toBeLessThan(0.9)
    expect(spiked).toBeGreaterThan(0.5)
  })
})
