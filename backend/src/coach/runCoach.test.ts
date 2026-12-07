import { asFamilyId, asPlayerId } from '@movenest/shared'
import { describe, expect, it } from 'vitest'
import { FamilyRepository, InMemoryDocumentStore } from '../lib/repository.js'
import { answer, scriptedBedrock, session, toolCall, validReport, type ScriptedReply } from '../testing/fakes.js'
import { CoachError, MAX_TURNS, runCoachReport } from './runCoach.js'
import { noRecordings } from './tools.js'

const NOW = Date.parse('2026-12-07T03:00:00.000Z')
const family = asFamilyId('family-a')
const playerId = asPlayerId('mom')

async function setup(replies: ScriptedReply[]) {
  const repo = new FamilyRepository(new InMemoryDocumentStore())
  await repo.savePlayer(family, { id: playerId, name: 'Mom', color: '#fff', createdAt: '2026-11-01T00:00:00.000Z' })
  const recent = session('mom', NOW - 2 * 24 * 60 * 60 * 1000)
  await repo.saveSession(family, recent)
  const bedrock = scriptedBedrock(replies)
  const run = () =>
    runCoachReport({
      model: { bedrock, modelId: 'test-model', maxTokens: 500, maxTurns: MAX_TURNS },
      repo,
      familyId: family,
      playerId,
      days: 14,
      nowMs: NOW,
      movementStats: noRecordings,
    })
  return { bedrock, recent, run }
}

/** Reads the session ids the model received in its latest get_sessions tool result. */
function idsFromLastToolResult(request: { messages: Array<{ content: unknown[] }> }): string[] {
  const results = request.messages.flatMap((m) => m.content) as Array<{
    toolResult?: { content: Array<{ json: { sessions?: Array<{ id: string }> } }> }
  }>
  const last = results.filter((c) => c.toolResult).at(-1)
  return last?.toolResult?.content[0]?.json.sessions?.map((s) => s.id) ?? []
}

describe('runCoachReport', () => {
  it('dispatches tool calls and returns a report grounded in the tool results', async () => {
    const { bedrock, recent, run } = await setup([
      toolCall('get_sessions', { playerId: 'mom', days: 14 }),
      (request) => answer(validReport(idsFromLastToolResult(request))),
    ])

    const { report, usage } = await run()

    expect(report.evidence).toEqual([{ claim: 'Recent squat sessions', sessionIds: [recent.id] }])
    expect(usage).toEqual({ inputTokens: 300, outputTokens: 60, toolCalls: 1 })
    expect(bedrock.requests[0]?.tools.map((t) => t.name)).toEqual([
      'get_player_profile',
      'get_sessions',
      'get_catalog',
      'get_program',
      'get_match_history',
      'get_movement_stats',
    ])
    expect(bedrock.requests[0]?.modelId).toBe('test-model')
  })

  it('repairs once after an invalid answer, then succeeds', async () => {
    const { bedrock, run } = await setup([
      toolCall('get_sessions', { playerId: 'mom' }),
      answer('Here you go: {"summary": "missing everything else"}'),
      (request) => answer(validReport(idsFromLastToolResult(request))),
    ])

    const { report } = await run()

    expect(report.weeklyPlan).toHaveLength(7)
    expect(JSON.stringify(bedrock.requests[2]?.messages.at(-1))).toContain('weeklyPlan')
  })

  it('fails with invalid_output when the repaired answer is still invalid', async () => {
    const { bedrock, run } = await setup([answer('not json'), answer('still not json')])

    await expect(run()).rejects.toMatchObject({ name: 'CoachError', code: 'invalid_output' })
    expect(bedrock.requests).toHaveLength(2)
  })

  it('rejects evidence the model never fetched, even for a real session', async () => {
    const replies: ScriptedReply[] = []
    const { bedrock, recent, run } = await setup(replies)
    replies.push(answer(validReport([recent.id])), answer(validReport(['01INVENTEDSESSIONID0000000'])))

    const error = await run().catch((e: unknown) => e)

    expect(error).toBeInstanceOf(CoachError)
    expect(JSON.stringify(bedrock.requests[1]?.messages.at(-1))).toContain('get_sessions did not return')
  })

  it('sends medical language and missing rest days back for repair', async () => {
    const medical = { ...validReport([]), summary: 'This could be a knee injury, see a physiotherapist.' }
    const noRest = {
      ...validReport([]),
      weeklyPlan: validReport([]).weeklyPlan.map((d) => ({ ...d, activity: { kind: 'squat' } })),
    }
    const { bedrock, run } = await setup([answer(medical), answer(noRest)])

    await expect(run()).rejects.toMatchObject({ code: 'invalid_output' })
    const repair = JSON.stringify(bedrock.requests[1]?.messages.at(-1))
    expect(repair).toContain('injury')
    expect(repair).toContain('physiotherapist')
  })

  it('returns tool input errors to the model instead of failing', async () => {
    const { bedrock, run } = await setup([
      toolCall('get_sessions', { playerId: 'mom', days: 365 }),
      answer(validReport([])),
    ])

    await run()

    expect(bedrock.requests[1]?.messages.at(-1)?.content[0]).toMatchObject({
      toolResult: { status: 'error', content: [{ json: { error: 'invalid_input' } }] },
    })
  })

  it(`stops after ${MAX_TURNS} turns`, async () => {
    const { bedrock, run } = await setup(
      Array.from({ length: MAX_TURNS + 1 }, (_, i) =>
        toolCall('get_player_profile', { playerId: 'mom' }, `t${i}`),
      ),
    )

    await expect(run()).rejects.toMatchObject({ code: 'max_turns' })
    expect(bedrock.requests).toHaveLength(MAX_TURNS)
  })
})
