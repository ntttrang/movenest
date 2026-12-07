import { describe, expect, it } from 'vitest'
import {
  asFamilyId,
  asJobId,
  asPlayerId,
  asSessionId,
  ulid,
} from '@movenest/shared'
import { FamilyRepository, InMemoryDocumentStore } from '../lib/repository.js'
import type { BedrockClient, ConversationMessage } from './bedrock.js'
import { runCoachJob } from './runCoach.js'

function fixtureReport(sessionId: string) {
  const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const
  return {
    summary: 'Solid squat consistency this week.',
    wins: ['Showed up four times'],
    focus: [
      {
        area: 'Depth',
        why: 'Several reps stopped high',
        cue: 'Sit back until thighs are parallel',
      },
    ],
    weeklyPlan: days.map((day) =>
      day === 'Sun'
        ? { day, activity: { kind: 'rest' as const }, target: 'Rest', minutes: 10 }
        : {
            day,
            activity: { kind: 'squat' as const },
            target: '12 squats',
            minutes: 15,
          },
    ),
    evidence: [{ claim: 'Completed squat sessions', sessionIds: [sessionId] }],
  }
}

function mockBedrock(sessionId: string): BedrockClient {
  let turn = 0
  return {
    async converse({ messages }) {
      turn += 1
      if (turn === 1) {
        return {
          stopReason: 'tool_use',
          toolUses: [
            {
              toolUseId: 't1',
              name: 'get_sessions',
              input: { playerId: 'player-1', days: 14 },
            },
          ],
          usage: { inputTokens: 100, outputTokens: 20 },
        }
      }
      // After tool result, return JSON
      void messages as ConversationMessage[]
      return {
        stopReason: 'end_turn',
        outputText: JSON.stringify(fixtureReport(sessionId)),
        usage: { inputTokens: 200, outputTokens: 150 },
      }
    },
  }
}

describe('runCoachJob', () => {
  it('runs tool loop and returns a valid report', async () => {
    const store = new InMemoryDocumentStore()
    const repo = new FamilyRepository(store)
    const familyId = asFamilyId('family-1')
    const sessionId = asSessionId(ulid())
    await repo.saveSession(familyId, {
      id: sessionId,
      playerId: asPlayerId('player-1'),
      activity: { kind: 'squat' },
      score: { kind: 'reps', reps: 8 },
      startedAt: '2026-12-05T10:00:00.000Z',
      endedAt: '2026-12-05T10:10:00.000Z',
    })

    const result = await runCoachJob(
      {
        familyId,
        jobId: asJobId(ulid()),
        playerId: asPlayerId('player-1'),
        days: 14,
      },
      { repo, bedrock: mockBedrock(sessionId) },
    )

    expect(result.report.weeklyPlan).toHaveLength(7)
    expect(result.usage.toolCalls).toBe(1)
    expect(result.report.evidence[0]?.sessionIds).toContain(sessionId)
  })
})
