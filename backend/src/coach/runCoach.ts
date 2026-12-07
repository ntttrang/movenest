import {
  CoachReportSchema,
  asSessionId,
  type CoachReport,
  type FamilyId,
  type PlayerId,
} from '@movenest/shared'
import { z } from 'zod'
import type { FamilyRepository } from '../lib/repository.js'
import type { BedrockClient, ConversationMessage, ContentPart, ToolSpec } from './bedrock.js'
import { reportIssues } from './checks.js'
import {
  COACH_TOOL_SPECS,
  runTool,
  type MovementStatsSource,
  type ToolContext,
  type ToolOutcome,
} from './tools.js'

export const MAX_TURNS = 6

export interface Usage {
  inputTokens: number
  outputTokens: number
  toolCalls: number
}

export interface ModelConfig {
  bedrock: BedrockClient
  modelId: string
  maxTokens: number
  maxTurns: number
}

export type Parsed<T> = { ok: true; value: T } | { ok: false; issues: string[] }

export type CoachErrorCode = 'invalid_output' | 'max_turns' | 'no_valid_plans'

export class CoachError extends Error {
  readonly code: CoachErrorCode

  constructor(code: CoachErrorCode, message: string) {
    super(message)
    this.name = 'CoachError'
    this.code = code
  }
}

export interface ToolBinding {
  specs: ToolSpec[]
  run(name: string, input: unknown): Promise<ToolOutcome>
}

export function bindCoachTools(ctx: ToolContext): ToolBinding {
  return { specs: COACH_TOOL_SPECS, run: (name, input) => runTool(name, input, ctx) }
}

export function addUsage(a: Usage, b: Usage): Usage {
  return {
    inputTokens: a.inputTokens + b.inputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    toolCalls: a.toolCalls + b.toolCalls,
  }
}

/** Parses the first-to-last brace span of a reply, so prose or code fences around the JSON are tolerated. */
export function parseJsonReply<S extends z.ZodType>(schema: S, text: string): Parsed<z.output<S>> {
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start < 0 || end <= start) return { ok: false, issues: ['reply must be one JSON object'] }
  let raw: unknown
  try {
    raw = JSON.parse(text.slice(start, end + 1))
  } catch (err) {
    return { ok: false, issues: [`invalid JSON: ${(err as Error).message}`] }
  }
  const result = schema.safeParse(raw)
  if (result.success) return { ok: true, value: result.data }
  return {
    ok: false,
    issues: result.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`),
  }
}

export function jsonSchemaPrompt(schema: z.ZodType): string {
  const { $schema: _dialect, ...json } = z.toJSONSchema(schema)
  return JSON.stringify(json)
}

/**
 * Converse loop: dispatch tool calls until the model answers, then parse the
 * answer. A rejected answer gets one repair turn; a second rejection fails.
 */
export async function runToolLoop<T>(args: {
  model: ModelConfig
  system: string
  prompt: string
  tools?: ToolBinding
  parse: (text: string) => Parsed<T>
}): Promise<{ value: T; usage: Usage }> {
  const { model, tools } = args
  const messages: ConversationMessage[] = [{ role: 'user', content: [{ text: args.prompt }] }]
  let usage: Usage = { inputTokens: 0, outputTokens: 0, toolCalls: 0 }
  let repaired = false

  for (let turn = 0; turn < model.maxTurns; turn++) {
    const res = await model.bedrock.converse({
      modelId: model.modelId,
      system: args.system,
      messages,
      tools: tools?.specs ?? [],
      maxTokens: model.maxTokens,
    })
    usage = addUsage(usage, { ...res.usage, toolCalls: 0 })

    if (tools && res.toolUses?.length) {
      const assistant: ContentPart[] = res.outputText ? [{ text: res.outputText }] : []
      messages.push({
        role: 'assistant',
        content: [...assistant, ...res.toolUses.map((toolUse) => ({ toolUse }))],
      })
      const results: ContentPart[] = []
      for (const call of res.toolUses) {
        const outcome = await tools.run(call.name, call.input)
        results.push({
          toolResult: {
            toolUseId: call.toolUseId,
            content: [{ json: outcome.json }],
            status: outcome.status,
          },
        })
      }
      usage = addUsage(usage, { inputTokens: 0, outputTokens: 0, toolCalls: res.toolUses.length })
      messages.push({ role: 'user', content: results })
      continue
    }

    const text = res.outputText ?? ''
    const parsed = args.parse(text)
    if (parsed.ok) return { value: parsed.value, usage }
    if (repaired) {
      throw new CoachError(
        'invalid_output',
        `Coach answer was rejected after one repair: ${parsed.issues.join('; ')}`,
      )
    }
    repaired = true
    messages.push(
      { role: 'assistant', content: [{ text: text || '(empty reply)' }] },
      {
        role: 'user',
        content: [
          {
            text: `Your answer was rejected:\n- ${parsed.issues.join('\n- ')}\nReply with the corrected JSON object only.`,
          },
        ],
      },
    )
  }
  throw new CoachError('max_turns', `Coach gave no final answer within ${model.maxTurns} turns`)
}

const REPORT_SYSTEM = `You are MoveNest Coach, a warm, encouraging fitness coach for families (parents and kids) who exercise with webcam games: squats, Touch Targets, Dodge, and yoga holds (tree, warrior2, chair).

Rules:
- Call get_player_profile and get_sessions before writing. Call get_catalog or get_program when you name a workout, flow, or party night. Call get_match_history for Nest Party. Call get_movement_stats only when squat form detail would help.
- A form cue in focus (such as "knees out") must appear in metrics.cues of a session you cite.
- Workout and flow days use the catalog minutes, within 20%.
- Ground every claim in the player's sessions. evidence[].sessionIds may only contain ids that get_sessions returned. With no sessions, return an empty evidence array and a gentle starter plan.
- weeklyPlan has exactly one entry for each day Mon to Sun and at least one {"kind":"rest"} day.
- At most 3 focus areas. Use short, friendly sentences a child can read.
- Never give medical advice or mention diagnoses, injuries, conditions, medication or therapy.
- Reply with only a JSON object that matches this JSON Schema:
${jsonSchemaPrompt(CoachReportSchema)}`

export interface CoachRunInput {
  model: ModelConfig
  repo: FamilyRepository
  familyId: FamilyId
  playerId: PlayerId
  days: number
  nowMs: number
  movementStats: MovementStatsSource
}

export async function runCoachReport(
  input: CoachRunInput,
): Promise<{ report: CoachReport; usage: Usage }> {
  const ctx: ToolContext = {
    repo: input.repo,
    familyId: input.familyId,
    nowMs: input.nowMs,
    movementStats: input.movementStats,
    seenSessionIds: new Set(),
    seenSessions: [],
  }
  const { value, usage } = await runToolLoop<CoachReport>({
    model: input.model,
    system: REPORT_SYSTEM,
    prompt: `Write a coach report for player ${input.playerId} covering the last ${input.days} days.`,
    tools: bindCoachTools(ctx),
    parse: (text) => {
      const parsed = parseJsonReply(CoachReportSchema, text)
      if (!parsed.ok) return parsed
      const issues = reportIssues(parsed.value, ctx.seenSessionIds, ctx.seenSessions)
      if (issues.length) return { ok: false, issues }
      const report: CoachReport = {
        ...parsed.value,
        evidence: parsed.value.evidence.map((e) => ({
          claim: e.claim,
          sessionIds: e.sessionIds.map(asSessionId),
        })),
      }
      return { ok: true, value: report }
    },
  })
  return { report: value, usage }
}
