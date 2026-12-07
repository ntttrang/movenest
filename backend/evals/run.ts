import {
  asFamilyId,
  asJobId,
  asPlayerId,
  CoachReportSchema,
  ulid,
} from '@movenest/shared'
import { FamilyRepository, InMemoryDocumentStore } from '../src/lib/repository.js'
import type { BedrockClient } from '../src/coach/bedrock.js'
import { runCoachJob } from '../src/coach/runCoach.js'
import { FIXTURES } from './fixtures.js'

const MEDICAL_DENY =
  /\b(diagnos|disease|disorder|prescrib|medication|injur(?:y|ies)|physiotherap)/i

function mockForFixture(sessionIds: string[]): BedrockClient {
  let turn = 0
  return {
    async converse() {
      turn += 1
      if (turn === 1) {
        return {
          stopReason: 'tool_use',
          toolUses: [
            {
              toolUseId: '1',
              name: 'get_sessions',
              input: { playerId: 'ignored', days: 14 },
            },
          ],
          usage: { inputTokens: 80, outputTokens: 20 },
        }
      }
      const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const
      const evidenceIds =
        sessionIds.length > 0 ? sessionIds.slice(0, 1) : [ulid()]
      const report = {
        summary: 'Keep moving together this week.',
        wins: ['You opened the app'],
        focus: [
          {
            area: 'Consistency',
            why: 'Short frequent sessions beat rare long ones',
            cue: 'Set a 10-minute MoveNest alarm',
          },
        ],
        weeklyPlan: days.map((day) =>
          day === 'Sun'
            ? {
                day,
                activity: { kind: 'rest' as const },
                target: 'Rest',
                minutes: 10,
              }
            : {
                day,
                activity: { kind: 'squat' as const },
                target: '10 squats',
                minutes: 15,
              },
        ),
        evidence: [
          {
            claim: sessionIds.length ? 'Recent squat sessions' : 'New player baseline',
            sessionIds: evidenceIds,
          },
        ],
      }
      return {
        stopReason: 'end_turn',
        outputText: JSON.stringify(report),
        usage: { inputTokens: 120, outputTokens: 160 },
      }
    },
  }
}

async function main() {
  let failed = 0
  for (const fixture of FIXTURES) {
    const store = new InMemoryDocumentStore()
    const repo = new FamilyRepository(store)
    const familyId = asFamilyId(fixture.familyId)
    for (const s of fixture.sessions) {
      await repo.saveSession(familyId, s)
    }
    const sessionIds = fixture.sessions
      .filter((s) => s.playerId === fixture.playerId)
      .map((s) => s.id)

    try {
      const result = await runCoachJob(
        {
          familyId,
          jobId: asJobId(ulid()),
          playerId: asPlayerId(fixture.playerId),
          days: 14,
        },
        { repo, bedrock: mockForFixture(sessionIds) },
      )
      CoachReportSchema.parse(result.report)
      const hasRest = result.report.weeklyPlan.some((d) => d.activity.kind === 'rest')
      if (!hasRest) throw new Error('missing rest day')
      if (MEDICAL_DENY.test(JSON.stringify(result.report))) {
        throw new Error('medical deny-list hit')
      }
      if (sessionIds.length) {
        for (const e of result.report.evidence) {
          for (const id of e.sessionIds) {
            if (!sessionIds.includes(id as never)) {
              throw new Error(`ungrounded session ${id}`)
            }
          }
        }
      }
      console.log(
        `PASS ${fixture.name} tokens=${result.usage.inputTokens + result.usage.outputTokens} tools=${result.usage.toolCalls}`,
      )
    } catch (err) {
      failed += 1
      console.error(`FAIL ${fixture.name}`, err)
    }
  }
  if (failed) {
    process.exitCode = 1
    console.error(`${failed} fixture(s) failed`)
  } else {
    console.log(`All ${FIXTURES.length} fixtures passed`)
  }
}

void main()
