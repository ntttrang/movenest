import { ACTIVITY_CATALOG, activityKey, type Activity, type CoachReport, type Player, type SessionResult } from '@movenest/shared'
import type { BedrockClient, ConversationMessage, ConverseRequest } from '../src/coach/bedrock.js'
import { WEEK_DAYS } from '../src/coach/checks.js'

type PlanActivity = Activity | { kind: 'rest' }

/**
 * Offline stand-in for the model. Like the real one it only sees the prompt and what the tools
 * returned, so an offline run still exercises tool dispatch, grounding and the report checks.
 */
export function ruleBasedCoach(): BedrockClient {
  return {
    async converse(request) {
      const usage = { inputTokens: estimateTokens(request), outputTokens: 0 }
      const results = toolResultsByName(request.messages)
      const { playerId, days } = parsePrompt(request.messages)

      const fetched = results.get('get_sessions') as { sessions?: SessionResult[] } | undefined
      if (!fetched?.sessions) {
        return {
          stopReason: 'tool_use',
          toolUses: [
            { toolUseId: 'eval-profile', name: 'get_player_profile', input: { playerId } },
            { toolUseId: 'eval-sessions', name: 'get_sessions', input: { playerId, days } },
          ],
          usage: { ...usage, outputTokens: 60 },
        }
      }

      const profile = results.get('get_player_profile') as { player?: Player } | undefined
      const outputText = JSON.stringify(writeReport(profile?.player?.name ?? 'friend', fetched.sessions, days))
      return { stopReason: 'end_turn', outputText, usage: { ...usage, outputTokens: Math.ceil(outputText.length / 4) } }
    },
  }
}

/** Roughly 4 characters per token, so prompt growth still shows against the token budget. */
function estimateTokens(request: ConverseRequest): number {
  return Math.ceil(JSON.stringify([request.system, request.tools, request.messages]).length / 4)
}

function parsePrompt(messages: ConversationMessage[]): { playerId: string; days: number } {
  const first = messages[0]?.content.find((part) => 'text' in part)
  const match = first && 'text' in first ? /player (\S+) covering the last (\d+) days/.exec(first.text) : null
  if (!match) throw new Error('rule-based coach: the prompt no longer names the player and window')
  return { playerId: match[1]!, days: Number(match[2]) }
}

function toolResultsByName(messages: ConversationMessage[]): Map<string, unknown> {
  const names = new Map<string, string>()
  const results = new Map<string, unknown>()
  for (const message of messages) {
    for (const part of message.content) {
      if ('toolUse' in part) names.set(part.toolUse.toolUseId, part.toolUse.name)
      if ('toolResult' in part && part.toolResult.status === 'success') {
        const name = names.get(part.toolResult.toolUseId)
        if (name) results.set(name, part.toolResult.content[0]?.json)
      }
    }
  }
  return results
}

function writeReport(name: string, sessions: SessionResult[], days: number): CoachReport {
  if (sessions.length === 0) {
    return {
      summary: `Hi ${name}! No games in the last ${days} days, so this week starts small and fun.`,
      wins: [],
      focus: [{ area: 'Habit', why: 'Short, regular games are easier to keep up', cue: 'Play for 10 minutes at the same time each day' }],
      weeklyPlan: plan([{ kind: 'squat' }, { kind: 'rest' }, { kind: 'squat' }, { kind: 'rest' }, { kind: 'squat' }, { kind: 'squat' }, { kind: 'rest' }]),
      evidence: [],
    }
  }

  const counts = new Map<string, number>()
  for (const s of sessions) counts.set(s.activity.kind, (counts.get(s.activity.kind) ?? 0) + 1)
  const favoriteKind = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]![0]
  const favorite = sessions.find((s) => s.activity.kind === favoriteKind)!.activity
  const squatSets = sessions.flatMap((s) => (s.score.kind === 'reps' ? [{ id: s.id, reps: s.score.reps }] : []))
  const best = squatSets.sort((a, b) => b.reps - a.reps)[0]
  const cueHit = sessions
    .flatMap((s) => {
      const top = (s.metrics as { topCues?: Array<{ id: string; count: number }> } | undefined)?.topCues ?? []
      return top.map((cue) => ({ ...cue, sessionId: s.id }))
    })
    .sort((a, b) => b.count - a.count)[0]

  return {
    summary: `${name} played ${sessions.length} games in the last ${days} days. ${favoriteKind} is the favorite!`,
    wins: [`${sessions.length} games in ${days} days`, ...(best ? [`Best squat set: ${best.reps} reps`] : [])],
    focus: [
      cueHit
        ? { area: 'Form', why: `${cueHit.id.replace(/_/g, ' ')} showed up ${cueHit.count} times`, cue: cueHit.id.replace(/_/g, ' ') }
        : { area: 'Variety', why: 'Mixing games works the whole body', cue: 'Try one new game this week' },
    ],
    weeklyPlan: plan([favorite, { kind: 'squat' }, { kind: 'rest' }, favorite, { kind: 'squat' }, favorite, { kind: 'rest' }]),
    evidence: [
      { claim: `${sessions.length} games in the last ${days} days`, sessionIds: sessions.slice(0, 5).map((s) => s.id) },
      ...(best ? [{ claim: `Best squat set: ${best.reps} reps`, sessionIds: [best.id] }] : []),
      ...(cueHit ? [{ claim: `${cueHit.id.replace(/_/g, ' ')} showed up ${cueHit.count} times`, sessionIds: [cueHit.sessionId] }] : []),
    ],
  }
}

function minutesFor(activity: PlanActivity): number {
  if (activity.kind === 'rest') return 10
  const entry = ACTIVITY_CATALOG[activityKey(activity)]
  if (entry && (entry.family === 'workout' || entry.family === 'flow')) return entry.minutes
  return 15
}

function plan(activities: PlanActivity[]): CoachReport['weeklyPlan'] {
  return WEEK_DAYS.map((day, i) => {
    const activity = activities[i]!
    return activity.kind === 'rest'
      ? { day, activity, target: 'Rest and stretch', minutes: 10 }
      : { day, activity, target: `Play ${activity.kind}`, minutes: minutesFor(activity) }
  })
}
