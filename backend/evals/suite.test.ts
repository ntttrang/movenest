import { describe, expect, it } from 'vitest'
import { DEFAULT_MAX_TOKENS } from '../src/coach/bedrock.js'
import { MAX_TURNS } from '../src/coach/runCoach.js'
import { validReport, weekPlan } from '../src/testing/fakes.js'
import { FIXTURES, sessionsInWindow } from './fixtures.js'
import { ruleBasedCoach } from './ruleBasedCoach.js'
import { evalIssues, runSuite } from './suite.js'

const fixture = (name: string) => FIXTURES.find((f) => f.name === name)!

describe('coach eval suite', () => {
  it('covers the PLAN.md family shapes plus yoga, party, and workout cues', () => {
    expect(FIXTURES.map((f) => f.name)).toEqual([
      'new',
      'consistent',
      'lapsed',
      'child',
      'two-player',
      'yoga-only',
      'party-kid',
      'workout-cues',
    ])
    expect(sessionsInWindow(fixture('lapsed'))).toEqual([])
    expect(fixture('lapsed').sessions.length).toBeGreaterThan(0)
    expect(new Set(fixture('two-player').sessions.map((s) => s.playerId)).size).toBe(2)
  })

  it('passes every check on all fixtures with the offline model', async () => {
    const result = await runSuite({
      bedrock: ruleBasedCoach(),
      modelId: 'offline',
      maxTokens: DEFAULT_MAX_TOKENS,
      maxTurns: MAX_TURNS,
    })
    expect(result.cases.map((c) => [c.name, c.issues])).toEqual(FIXTURES.map((f) => [f.name, []]))
    expect(result.issues).toEqual([])
    const consistent = result.cases.find((c) => c.name === 'consistent')!
    expect(consistent.modelCalls).toBe(2)
  })

  it("flags a report that cites the other player's sessions, skips rest and uses medical words", () => {
    const twoPlayer = fixture('two-player')
    const lanIds = twoPlayer.sessions.filter((s) => s.playerId === 'lan').map((s) => s.id)
    const report = {
      ...validReport(lanIds.slice(0, 2)),
      summary: 'Squats will help your arthritis.',
      weeklyPlan: weekPlan(null),
    }
    const issues = evalIssues(twoPlayer, report)
    expect(issues).toEqual([
      'weekly plan has no rest day',
      expect.stringMatching(/^medical language: /),
      `evidence cites sessions that are not this player's: ${lanIds.slice(0, 2).join(', ')}`,
    ])
  })

  it('flags a player with recent sessions but no evidence, and schema-invalid output', () => {
    expect(evalIssues(fixture('consistent'), validReport([]))).toEqual([
      'no evidence although the player has sessions in the window',
    ])
    expect(evalIssues(fixture('new'), { summary: '' })[0]).toMatch(/^schema: /)
  })
})
