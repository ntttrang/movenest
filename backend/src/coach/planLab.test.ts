import { describe, expect, it } from 'vitest'
import { verifyPlan } from './planLab.js'
import type { WeeklyPlanDay } from '@movenest/shared'

const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const

function planWithRest(): WeeklyPlanDay[] {
  return days.map((day) =>
    day === 'Sun'
      ? { day, activity: { kind: 'rest' }, target: 'Rest', minutes: 10 }
      : { day, activity: { kind: 'squat' }, target: '10', minutes: 15 },
  )
}

describe('verifyPlan', () => {
  it('accepts a balanced week', () => {
    expect(verifyPlan(planWithRest())).toEqual([])
  })

  it('rejects missing rest day', () => {
    const plan = planWithRest().map((d) =>
      d.day === 'Sun'
        ? { ...d, activity: { kind: 'squat' as const }, target: '10', minutes: 15 }
        : d,
    )
    expect(verifyPlan(plan).join(' ')).toMatch(/rest/)
  })
})
