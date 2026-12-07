import {
  CoachReportSchema,
  asSessionId,
  type CoachReport,
  type FamilyId,
  type JobId,
  type PlayerId,
} from '@movenest/shared'
import type { FamilyRepository } from '../lib/repository.js'
import type { BedrockClient, ConversationMessage } from './bedrock.js'
import { COACH_TOOLS, runTool } from './tools.js'

const MEDICAL_DENY =
  /\b(diagnos|disease|disorder|prescrib|medication|injur(?:y|ies)|physiotherap)/i

export const DEFAULT_MODEL_ID =
  'global.anthropic.claude-haiku-4-5-20251001-v1:0'

export interface CoachRunInput {
  familyId: FamilyId
  jobId: JobId
  playerId: PlayerId
  days: number
}

export interface CoachRunResult {
  report: CoachReport
  usage: { inputTokens: number; outputTokens: number; toolCalls: number }
}

const SYSTEM = `You are MoveNest Coach, a friendly family fitness coach.
Use tools to read the player's real history. Never invent session IDs.
Return ONLY a JSON object matching the CoachReport schema:
{ summary, wins[], focus[{area,why,cue}] (max 3), weeklyPlan[7 days Mon-Sun], evidence[{claim,sessionIds[]}] }.
Include at least one rest day. No medical diagnosis or injury advice.
Keep language large-print friendly for kids and parents.`

export async function runCoachJob(
  input: CoachRunInput,
  deps: {
    repo: FamilyRepository
    bedrock: BedrockClient
    modelId?: string
    maxTokens?: number
    maxTurns?: number
    now?: Date
  },
): Promise<CoachRunResult> {
  const modelId = deps.modelId ?? process.env.MODEL_ID ?? DEFAULT_MODEL_ID
  const maxTokens = deps.maxTokens ?? 1200
  const maxTurns = deps.maxTurns ?? 6
  const now = deps.now ?? new Date()

  const messages: ConversationMessage[] = [
    {
      role: 'user',
      content: [
        {
          text: `Create a coach report for playerId=${input.playerId} using the last ${input.days} days of history. Call tools as needed, then return the JSON report only.`,
        },
      ],
    },
  ]

  let inputTokens = 0
  let outputTokens = 0
  let toolCalls = 0
  let repairUsed = false

  for (let turn = 0; turn < maxTurns; turn++) {
    const result = await deps.bedrock.converse({
      modelId,
      system: SYSTEM,
      messages,
      tools: COACH_TOOLS,
      maxTokens,
    })
    inputTokens += result.usage.inputTokens
    outputTokens += result.usage.outputTokens

    if (result.toolUses?.length) {
      messages.push({
        role: 'assistant',
        content: result.toolUses.map((t) => ({
          toolUse: {
            toolUseId: t.toolUseId,
            name: t.name,
            input: t.input,
          },
        })),
      })
      const toolResults: ConversationMessage['content'] = []
      for (const t of result.toolUses) {
        toolCalls += 1
        const out = await runTool(
          t.name,
          (t.input ?? {}) as Record<string, unknown>,
          { repo: deps.repo, familyId: input.familyId, now },
        )
        toolResults.push({
          toolResult: {
            toolUseId: t.toolUseId,
            content: [{ json: out }],
          },
        })
      }
      messages.push({ role: 'user', content: toolResults })
      continue
    }

    const text = result.outputText ?? ''
    const parsed = tryParseReport(text)
    if (parsed.success) {
      assertSafe(parsed.data)
      await assertEvidence(parsed.data, input, deps.repo)
      const report: CoachReport = {
        ...parsed.data,
        evidence: parsed.data.evidence.map((e) => ({
          claim: e.claim,
          sessionIds: e.sessionIds.map((id) => asSessionId(id)),
        })),
      }
      return {
        report,
        usage: { inputTokens, outputTokens, toolCalls },
      }
    }

    if (!repairUsed) {
      repairUsed = true
      messages.push({
        role: 'assistant',
        content: [{ text }],
      })
      messages.push({
        role: 'user',
        content: [
          {
            text: `Your JSON was invalid: ${parsed.error}. Return corrected JSON only.`,
          },
        ],
      })
      continue
    }

    throw new Error(`Coach output failed validation: ${parsed.error}`)
  }

  throw new Error('Coach exceeded max tool turns')
}

type ParsedReport = ReturnType<typeof CoachReportSchema.parse>

function tryParseReport(
  text: string,
): { success: true; data: ParsedReport } | { success: false; error: string } {
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start < 0 || end < 0) return { success: false, error: 'no JSON object' }
  try {
    const raw = JSON.parse(text.slice(start, end + 1))
    const data = CoachReportSchema.parse(raw)
    return { success: true, data }
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : 'parse error',
    }
  }
}

function assertSafe(report: ParsedReport): void {
  const blob = JSON.stringify(report)
  if (MEDICAL_DENY.test(blob)) {
    throw new Error('Coach report failed safety deny-list')
  }
}

async function assertEvidence(
  report: ParsedReport,
  input: CoachRunInput,
  repo: FamilyRepository,
): Promise<void> {
  const sessions = await repo.listSessions(input.familyId, {
    playerId: input.playerId,
    limit: 200,
  })
  const ids = new Set(sessions.map((s) => s.id as string))
  for (const e of report.evidence) {
    for (const id of e.sessionIds) {
      if (!ids.has(id)) {
        if (sessions.length === 0) continue
        throw new Error(`Evidence cites unknown session ${id}`)
      }
    }
  }
  const hasRest = report.weeklyPlan.some(
    (d: ParsedReport['weeklyPlan'][number]) => d.activity.kind === 'rest',
  )
  if (!hasRest) throw new Error('Weekly plan missing rest day')
}
