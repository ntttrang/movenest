import {
  asPlayerId,
  asSessionId,
  type FamilyId,
  type SessionId,
} from '@movenest/shared'
import { z } from 'zod'
import type { FamilyRepository } from '../lib/repository.js'
import { DAY_MS } from '../lib/time.js'
import type { ToolSpec } from './bedrock.js'

export interface MovementStats {
  sessionId: string
  recording: 'present' | 'missing'
  /** Per-rep depth and tempo; empty until recording analysis lands (PLAN P9). */
  reps: Array<{ depthDeg: number; tempoMs: number }>
}

export type MovementStatsSource = (
  familyId: FamilyId,
  sessionId: SessionId,
) => Promise<MovementStats>

export interface ToolContext {
  repo: FamilyRepository
  familyId: FamilyId
  nowMs: number
  movementStats: MovementStatsSource
  /** Ids get_sessions returned in this job; a report may cite only these. */
  seenSessionIds: Set<string>
}

export interface ToolOutcome {
  status: 'success' | 'error'
  json: Record<string, unknown>
}

interface CoachTool {
  spec: ToolSpec
  run(input: unknown, ctx: ToolContext): Promise<Record<string, unknown>>
}

/** The zod schema is the one source for both the JSON Schema Bedrock sees and input parsing. */
function defineTool<S extends z.ZodType>(
  name: string,
  description: string,
  input: S,
  run: (input: z.output<S>, ctx: ToolContext) => Promise<Record<string, unknown>>,
): CoachTool {
  const { $schema: _dialect, ...inputSchema } = z.toJSONSchema(input, { io: 'input' })
  return {
    spec: { name, description, inputSchema },
    run: (raw, ctx) => run(input.parse(raw), ctx),
  }
}

const COACH_TOOLS: CoachTool[] = [
  defineTool(
    'get_player_profile',
    'Name, color and join date of one player in this family.',
    z.object({ playerId: z.string().min(1) }),
    async ({ playerId }, ctx) => {
      const player = await ctx.repo.getPlayer(ctx.familyId, asPlayerId(playerId))
      return player ? { player } : { error: 'player_not_found' }
    },
  ),
  defineTool(
    'get_sessions',
    'Sessions one player finished in the last N days (1-90), newest first, with activity and score.',
    z.object({
      playerId: z.string().min(1),
      days: z.number().int().min(1).max(90).default(14),
    }),
    async ({ playerId, days }, ctx) => {
      const sessions = await ctx.repo.listSessions(ctx.familyId, {
        playerId: asPlayerId(playerId),
        sinceMs: ctx.nowMs - days * DAY_MS,
        limit: 100,
      })
      for (const s of sessions) ctx.seenSessionIds.add(s.id)
      return { sessions: sessions.map(({ recordingKey: _key, ...s }) => s) }
    },
  ),
  defineTool(
    'get_movement_stats',
    'Squat depth and tempo per rep from a session skeleton recording, when one was uploaded.',
    z.object({ sessionId: z.string().min(1) }),
    async ({ sessionId }, ctx) => {
      const session = await ctx.repo.getSession(ctx.familyId, asSessionId(sessionId))
      if (!session) return { error: 'session_not_found' }
      return { ...(await ctx.movementStats(ctx.familyId, session.id)) }
    },
  ),
]

export const COACH_TOOL_SPECS: ToolSpec[] = COACH_TOOLS.map((t) => t.spec)

/** Runs one model-requested tool. Bad input or an unknown name goes back to the model as an error result. */
export async function runTool(
  name: string,
  input: unknown,
  ctx: ToolContext,
): Promise<ToolOutcome> {
  const tool = COACH_TOOLS.find((t) => t.spec.name === name)
  if (!tool) return { status: 'error', json: { error: `unknown tool ${name}` } }
  try {
    return { status: 'success', json: await tool.run(input, ctx) }
  } catch (err) {
    if (err instanceof z.ZodError) {
      return { status: 'error', json: { error: 'invalid_input', issues: err.issues } }
    }
    throw err
  }
}

/** Movement stats for environments with no recordings bucket (tests, evals). */
export const noRecordings: MovementStatsSource = async (_familyId, sessionId) => ({
  sessionId,
  recording: 'missing',
  reps: [],
})
