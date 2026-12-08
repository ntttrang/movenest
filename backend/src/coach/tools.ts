import {
  ACTIVITY_CATALOG,
  activityKey,
  asPlayerId,
  asSessionId,
  type ActivityKey,
  type FamilyId,
  type SessionId,
  type SessionMetrics,
  type SessionResult,
} from '@movenest/shared'
import { z } from 'zod'
import type { FamilyRepository } from '../lib/repository.js'
import { DAY_MS } from '../lib/time.js'
import type { ToolSpec } from './bedrock.js'

export interface MovementStats {
  sessionId: string
  recording: 'present' | 'missing'
  /** Per-rep depth (min knee angle) and tempo (ms between stand-ups). */
  reps: Array<{ depthDeg: number; tempoMs: number }>
  activityKey?: string
  analyzer?: string
  summary?: string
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
  /** Original sessions behind those ids, for cue grounding. */
  seenSessions: SessionResult[]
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
      for (const s of sessions) {
        ctx.seenSessionIds.add(s.id)
        ctx.seenSessions.push(s)
      }
      return { sessions: sessions.map(compactSession) }
    },
  ),
  defineTool(
    'get_catalog',
    'Activities this family can play: key, title, family, minutes, intensity, level, and a short description.',
    z.object({}),
    async () => ({
      activities: Object.values(ACTIVITY_CATALOG)
        .filter((entry) => !entry.hidden)
        .map((entry) => ({
          key: entry.key,
          title: entry.title,
          family: entry.family,
          minutes: entry.minutes,
          intensity: entry.intensity,
          level: entry.level,
          description: entry.description,
          unlockAfter: entry.unlockAfter ?? [],
        })),
    }),
  ),
  defineTool(
    'get_program',
    'Blocks inside one workout, or poses inside one flow. Minutes come from the catalog.',
    z.object({ key: z.string().min(1) }),
    async ({ key }) => {
      const entry = ACTIVITY_CATALOG[key as ActivityKey]
      const program = PROGRAMS[key]
      if (!entry || entry.hidden || !program) return { error: 'program_not_found' }
      return { key, title: entry.title, minutes: entry.minutes, ...program }
    },
  ),
  defineTool(
    'get_match_history',
    'Nest Party results for one player: wins, ties, and which minigames they won.',
    z.object({ playerId: z.string().min(1) }),
    async ({ playerId }, ctx) => {
      const id = asPlayerId(playerId)
      const matches = await ctx.repo.listMatches(ctx.familyId, { playerId: id, limit: 20 })
      const winsByGame: Record<string, number> = {}
      let wins = 0
      let ties = 0
      for (const match of matches) {
        const slot = match.players[0] === id ? '0' : '1'
        if (match.winner === 'tie') ties += 1
        else if (match.winner === slot) wins += 1
        for (const round of match.rounds) {
          if (round.winner === slot || round.winner === 'tie') {
            winsByGame[round.key] = (winsByGame[round.key] ?? 0) + 1
          }
        }
      }
      return { matches: matches.length, wins, ties, winsByGame }
    },
  ),
  defineTool(
    'get_movement_stats',
    'Movement summary for a session recording: squat depth in L, hold sway, jack cadence, or lunge balance.',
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

const PROGRAMS: Record<string, { blocks?: Array<{ key: string; title: string }>; poses?: string[] }> = {
  'workout:wake-up-five': {
    blocks: [
      { key: 'exercise:jumping-jack', title: 'Jumping jacks' },
      { key: 'exercise:squat', title: 'Squats' },
      { key: 'exercise:high-knees', title: 'High knees' },
      { key: 'exercise:reverse-lunge', title: 'Reverse lunges' },
      { key: 'exercise:squat-hold', title: 'Squat hold' },
    ],
  },
  'workout:leg-day-lite': {
    blocks: [
      { key: 'exercise:squat', title: 'Squats' },
      { key: 'exercise:reverse-lunge', title: 'Reverse lunges' },
      { key: 'exercise:squat-hold', title: 'Squat hold' },
      { key: 'exercise:jumping-jack', title: 'Jumping jacks' },
    ],
  },
  'workout:cardio-burst': {
    blocks: [
      { key: 'exercise:jumping-jack', title: 'Jumping jacks' },
      { key: 'exercise:high-knees', title: 'High knees' },
      { key: 'exercise:squat', title: 'Squats' },
    ],
  },
  'flow:sunrise-stretch': {
    poses: ['mountain', 'standing-side-bend', 'standing-forward-fold', 'half-lift', 'chair'],
  },
  'flow:little-tree': { poses: ['mountain', 'tree', 'goddess', 'chair', 'warrior2'] },
}

function compactSession(session: SessionResult): Record<string, unknown> {
  const { recordingKey: _key, metrics, ...rest } = session
  return {
    ...rest,
    activityKey: activityKey(session.activity),
    context: session.context ?? null,
    metrics: compactMetrics(metrics),
  }
}

function compactMetrics(metrics: SessionMetrics | undefined): Record<string, unknown> {
  const cues = Object.entries(metrics?.cues ?? {})
    .sort((a, b) => (b[1] ?? 0) - (a[1] ?? 0))
    .slice(0, 3)
    .map(([id, count]) => ({ id, count }))
  const depths = (metrics?.reps ?? []).map((rep) => rep.depthL).filter((d): d is number => d !== undefined)
  const holds = (metrics?.holds ?? []).map((hold) => hold.ms)
  return {
    topCues: cues,
    bestHoldMs: holds.length ? Math.max(...holds) : null,
    avgDepthL: depths.length ? depths.reduce((a, b) => a + b, 0) / depths.length : null,
  }
}

/** Movement stats for environments with no recordings bucket (tests, evals). */
export const noRecordings: MovementStatsSource = async (_familyId, sessionId) => ({
  sessionId,
  recording: 'missing',
  reps: [],
})
