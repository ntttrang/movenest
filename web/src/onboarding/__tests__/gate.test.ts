import { describe, expect, it } from 'vitest'
import { framingForChoice, wantsReadyCheck } from '../gate'

describe('Ready Check gate', () => {
  it('maps activity choices to framing', () => {
    expect(framingForChoice({ id: 'squat' })).toBe('full-body')
    expect(framingForChoice({ id: 'targets' })).toBe('upper-body')
    expect(framingForChoice({ id: 'yoga', pose: 'tree' })).toBe('full-body')
  })

  it('skips for fixture deep-links unless ready=1', () => {
    expect(wantsReadyCheck('?camera=fixture:standing', { hasFixture: true })).toBe(false)
    expect(wantsReadyCheck('?camera=fixture:standing&ready=1', { hasFixture: true })).toBe(true)
    expect(wantsReadyCheck('?ready=0')).toBe(false)
    expect(wantsReadyCheck('')).toBe(true)
  })
})
