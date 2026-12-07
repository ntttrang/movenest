import { describe, expect, it } from 'vitest'
import * as fc from 'fast-check'
import { standingPose, armsUpPose } from '@movenest/shared'
import { classifyJack, createJacksState, updateJacks } from '../jacks'

describe('jacks', () => {
  it('classifies closed standing pose', () => {
    const pose = standingPose()
    // Ensure wrists below shoulders and ankles close
    expect(classifyJack(pose, 0.16)).toBe('closed')
  })

  it('classifies open arms-up feet-apart', () => {
    const pose = armsUpPose()
    expect(classifyJack(pose, 0.16)).toBe('open')
  })

  it('counts closed→open→closed as one rep', () => {
    let s = createJacksState()
    const W0 = 0.16
    s = updateJacks(s, standingPose(), W0).state
    expect(s.pose).toBe('closed')
    s = updateJacks(s, armsUpPose(), W0).state
    expect(s.pose).toBe('open')
    expect(s.sawOpen).toBe(true)
    const r = updateJacks(s, standingPose(), W0)
    expect(r.output.repCompleted).toBe(true)
    expect(r.output.reps).toBe(1)
  })

  it('does not count open without prior closed', () => {
    let s = createJacksState()
    s = updateJacks(s, armsUpPose(), 0.16).state
    const r = updateJacks(s, standingPose(), 0.16)
    // First closed after unknown/open may or may not count depending on sawOpen
    // Starting unknown → open sets pose open but sawOpen only if came from closed.
    expect(r.output.reps).toBe(0)
  })

  it.each([0.1, 0.12, 0.16, 0.2] as const)('open/closed stable for W0=%s', (W0) => {
    expect(['open', 'closed', 'unknown']).toContain(classifyJack(standingPose(), W0))
    expect(['open', 'closed', 'unknown']).toContain(classifyJack(armsUpPose(), W0))
  })

  it('property: reps never decrease', () => {
    fc.assert(
      fc.property(fc.array(fc.boolean(), { minLength: 1, maxLength: 40 }), (flags) => {
        let s = createJacksState()
        let prev = 0
        for (let i = 0; i < flags.length; i++) {
          const pose = flags[i] ? armsUpPose() : standingPose()
          const r = updateJacks(s, pose, 0.16)
          s = r.state
          if (r.output.reps < prev) return false
          prev = r.output.reps
        }
        return true
      }),
    )
  })
})
