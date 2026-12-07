import type { FamilyRepository } from '../lib/repository.js'
import type { FamilyId, PlayerId, SessionId } from '@movenest/shared'
import type { ToolSpec } from './bedrock.js'

export const COACH_TOOLS: ToolSpec[] = [
  {
    name: 'get_player_profile',
    description: 'Get a player name and color in this family.',
    inputSchema: {
      type: 'object',
      properties: { playerId: { type: 'string' } },
      required: ['playerId'],
    },
  },
  {
    name: 'get_sessions',
    description: 'List recent sessions for a player within N days.',
    inputSchema: {
      type: 'object',
      properties: {
        playerId: { type: 'string' },
        days: { type: 'number' },
      },
      required: ['playerId'],
    },
  },
  {
    name: 'get_movement_stats',
    description:
      'Get squat depth/tempo stats from a session recording when available.',
    inputSchema: {
      type: 'object',
      properties: { sessionId: { type: 'string' } },
      required: ['sessionId'],
    },
  },
]

export async function runTool(
  name: string,
  input: Record<string, unknown>,
  ctx: { repo: FamilyRepository; familyId: FamilyId; now: Date },
): Promise<unknown> {
  if (name === 'get_player_profile') {
    const players = await ctx.repo.listPlayers(ctx.familyId)
    const player = players.find((p) => p.id === input.playerId)
    return player ?? { error: 'not_found' }
  }
  if (name === 'get_sessions') {
    const days = typeof input.days === 'number' ? input.days : 14
    const from = new Date(ctx.now.getTime() - days * 86400000).toISOString()
    const sessions = await ctx.repo.listSessions(ctx.familyId, {
      playerId: input.playerId as PlayerId,
      limit: 100,
    })
    return sessions.filter((s) => s.startedAt >= from)
  }
  if (name === 'get_movement_stats') {
    const session = await ctx.repo.getSession(
      ctx.familyId,
      input.sessionId as SessionId,
    )
    if (!session?.recordingKey) {
      return { available: false, reason: 'no_recording' }
    }
    return {
      available: true,
      recordingKey: session.recordingKey,
      note: 'Landmark stats computed when recordings are uploaded (P9).',
    }
  }
  return { error: `unknown_tool:${name}` }
}
