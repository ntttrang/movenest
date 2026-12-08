import { asFamilyId, asPlayerId } from '@movenest/shared'
import { describe, expect, it } from 'vitest'
import { FamilyRepository, InMemoryDocumentStore } from '../lib/repository.js'
import { answer, scriptedBedrock, session, toolCall, weekPlan } from '../testing/fakes.js'
import { planIssues, unlockedActivities } from './checks.js'
import { runPlanLab } from './planLab.js'
import { MAX_TURNS } from './runCoach.js'
import { noRecordings } from './tools.js'

const NOW = Date.parse('2026-12-07T03:00:00.000Z')
const squatOnly = unlockedActivities([])

describe('planIssues', () => {
  it('accepts a balanced week of unlocked activities', () => {
    expect(planIssues(weekPlan(), squatOnly)).toEqual([])
  })

  it('rejects a week with no rest day', () => {
    expect(planIssues(weekPlan(null), squatOnly).join()).toMatch(/rest/)
  })

  it('rejects total minutes outside the band', () => {
    expect(planIssues(weekPlan('Sun', 60), squatOnly).join()).toMatch(/total minutes 370/)
    expect(planIssues(weekPlan('Sun', 2), squatOnly).join()).toMatch(/total minutes 22/)
  })

  it('rejects activities the player has not played yet', () => {
    const plan = weekPlan().map((d) =>
      d.day === 'Tue' ? { ...d, activity: { kind: 'targets' as const } } : d,
    )
    expect(planIssues(plan, squatOnly).join()).toMatch(/not unlocked yet: game:touch-targets/)
    const played = unlockedActivities([
      session('p', NOW, { kind: 'points', points: 1, hits: 1, misses: 0 }, { kind: 'targets' }),
    ])
    expect(planIssues(plan, played)).toEqual([])
  })

  it('drops a workout day that misstates the catalog minutes', () => {
    const unlocked = unlockedActivities([])
    unlocked.add('workout:wake-up-five')
    const plan = weekPlan().map((d) =>
      d.day === 'Mon'
        ? { ...d, activity: { kind: 'workout' as const, workout: 'wake-up-five' as const }, minutes: 15 }
        : d,
    )
    expect(planIssues(plan, unlocked).join()).toMatch(/Wake-Up Five is 15 min; catalog is 5 min/)
  })

  it('requires a flow to be completed twice before its unlock', () => {
    const unlocked = unlockedActivities([
      session('p', NOW, { kind: 'flow', posesHeld: 1, posesTotal: 5, holdMs: 1000, avgMatch: 0.5, minutes: 10 }, {
        kind: 'flow',
        session: 'warrior-path',
      }),
    ])
    unlocked.add('flow:balance-builders')
    const plan = weekPlan().map((d) =>
      d.day === 'Mon'
        ? { ...d, activity: { kind: 'flow' as const, session: 'balance-builders' as const }, minutes: 8 }
        : d,
    )
    expect(planIssues(plan, unlocked, []).join()).toMatch(/flow:warrior-path/)
    const twice = [
      session('p', NOW, { kind: 'flow', posesHeld: 5, posesTotal: 5, holdMs: 1000, avgMatch: 0.8, minutes: 10 }, {
        kind: 'flow',
        session: 'warrior-path',
      }),
      session('p', NOW - 86_400_000, { kind: 'flow', posesHeld: 5, posesTotal: 5, holdMs: 1000, avgMatch: 0.8, minutes: 10 }, {
        kind: 'flow',
        session: 'warrior-path',
      }),
    ]
    expect(planIssues(plan, unlocked, twice).join()).not.toMatch(/warrior-path/)
  })
})

describe('runPlanLab', () => {
  it('drops candidates that fail the checks and judges only the rest', async () => {
    const repo = new FamilyRepository(new InMemoryDocumentStore())
    const family = asFamilyId('family-a')
    await repo.saveSession(family, session('mom', NOW - 24 * 60 * 60 * 1000))
    const generated = {
      candidates: [
        { strategy: 'consistency', plan: weekPlan(), rationale: 'Daily habit' },
        { strategy: 'challenge', plan: weekPlan(null, 20), rationale: 'Push every day' },
        { strategy: 'play-first', plan: weekPlan('Wed'), rationale: 'Fun first' },
      ],
    }
    const judgement = {
      scores: [
        { strategy: 'consistency', adherence: 5, progression: 3, balance: 4, fun: 3 },
        { strategy: 'play-first', adherence: 4, progression: 3, balance: 4, fun: 5 },
      ],
      recommended: 'play-first',
      comparison: 'Play-first keeps a young player engaged.',
    }
    const bedrock = scriptedBedrock([
      toolCall('get_sessions', { playerId: 'mom' }),
      answer(generated),
      answer(judgement),
    ])

    const { result, usage } = await runPlanLab({
      model: { bedrock, modelId: 'm', maxTokens: 500, maxTurns: MAX_TURNS },
      repo,
      familyId: family,
      playerId: asPlayerId('mom'),
      days: 21,
      nowMs: NOW,
      movementStats: noRecordings,
    })

    expect(result.dropped).toEqual([{ strategy: 'challenge', issues: [expect.stringMatching(/rest/)] }])
    expect(result.candidates.map((c) => [c.strategy, c.scores.fun])).toEqual([
      ['consistency', 3],
      ['play-first', 5],
    ])
    expect(result.recommended).toBe('play-first')
    expect(JSON.stringify(bedrock.requests[2]?.messages[0])).not.toContain('challenge')
    expect(bedrock.requests[2]?.tools).toEqual([])
    expect(usage.toolCalls).toBe(1)
  })

  it('fails when the evaluator recommends a dropped plan twice', async () => {
    const repo = new FamilyRepository(new InMemoryDocumentStore())
    const generated = {
      candidates: [
        { strategy: 'consistency', plan: weekPlan(), rationale: 'a' },
        { strategy: 'challenge', plan: weekPlan(null), rationale: 'b' },
        { strategy: 'play-first', plan: weekPlan(), rationale: 'c' },
      ],
    }
    const badJudgement = {
      scores: [
        { strategy: 'consistency', adherence: 3, progression: 3, balance: 3, fun: 3 },
        { strategy: 'play-first', adherence: 3, progression: 3, balance: 3, fun: 3 },
      ],
      recommended: 'challenge',
      comparison: 'Challenge is best.',
    }
    const bedrock = scriptedBedrock([answer(generated), answer(badJudgement), answer(badJudgement)])

    await expect(
      runPlanLab({
        model: { bedrock, modelId: 'm', maxTokens: 500, maxTurns: MAX_TURNS },
        repo,
        familyId: asFamilyId('family-a'),
        playerId: asPlayerId('mom'),
        days: 21,
        nowMs: NOW,
        movementStats: noRecordings,
      }),
    ).rejects.toMatchObject({ code: 'invalid_output' })
  })
})
