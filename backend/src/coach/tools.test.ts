import { asFamilyId, asMatchId, asPlayerId } from '@movenest/shared'
import { describe, expect, it } from 'vitest'
import { FamilyRepository, InMemoryDocumentStore } from '../lib/repository.js'
import { session } from '../testing/fakes.js'
import { noRecordings, runTool, type ToolContext } from './tools.js'

const NOW = Date.parse('2026-12-07T03:00:00.000Z')

function ctx(repo: FamilyRepository): ToolContext {
  return {
    repo,
    familyId: asFamilyId('family-a'),
    nowMs: NOW,
    movementStats: noRecordings,
    seenSessionIds: new Set(),
    seenSessions: [],
  }
}

describe('coach catalog tools', () => {
  it('returns catalog minutes and a workout program', async () => {
    const toolCtx = ctx(new FamilyRepository(new InMemoryDocumentStore()))
    const catalog = await runTool('get_catalog', {}, toolCtx)
    const activities = catalog.json.activities as Array<{ key: string; minutes: number }>
    expect(activities.find((a) => a.key === 'workout:wake-up-five')?.minutes).toBe(5)
    expect(activities.find((a) => a.key === 'game:rain-maker')).toBeUndefined()
    expect(activities.find((a) => a.key === 'workout:leg-day-lite')).toBeUndefined()
    expect(activities.find((a) => a.key === 'game:dumpling-catch')).toBeTruthy()
    const program = await runTool('get_program', { key: 'workout:wake-up-five' }, toolCtx)
    expect(program.json.blocks).toHaveLength(5)
    expect(program.json.minutes).toBe(5)
    const hidden = await runTool('get_program', { key: 'workout:leg-day-lite' }, toolCtx)
    expect(hidden.json).toEqual({ error: 'program_not_found' })
  })

  it('summarizes the top form cues and match wins', async () => {
    const repo = new FamilyRepository(new InMemoryDocumentStore())
    const family = asFamilyId('family-a')
    await repo.saveSession(family, {
      ...session('kim', NOW - 86_400_000, { kind: 'reps', reps: 8 }),
      metrics: { cues: { knees_out: 9, sit_lower: 1, arms_up: 4, chest_up: 2 } },
    })
    await repo.saveMatch(family, {
      id: asMatchId('match-1'),
      players: [asPlayerId('kim'), asPlayerId('pia')],
      rounds: [{ key: 'game:dumpling-catch', winner: '0', scores: [3, 1] }],
      winner: '0',
      seed: 1,
      createdAt: new Date(NOW).toISOString(),
    })
    const toolCtx = ctx(repo)
    const sessions = await runTool('get_sessions', { playerId: 'kim', days: 14 }, toolCtx)
    const row = (sessions.json.sessions as Array<{ metrics: { topCues: Array<{ id: string }> } }>)[0]
    expect(row?.metrics.topCues.map((c) => c.id)).toEqual(['knees_out', 'arms_up', 'chest_up'])
    const matches = await runTool('get_match_history', { playerId: 'kim' }, toolCtx)
    expect(matches.json).toMatchObject({ matches: 1, wins: 1, winsByGame: { 'game:dumpling-catch': 1 } })
  })
})
