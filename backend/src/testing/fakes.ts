import {
  asPlayerId,
  asSessionId,
  ulid,
  type Activity,
  type Score,
  type SessionResult,
} from '@movenest/shared'
import type { BedrockClient, ConverseRequest, ConverseResult } from '../coach/bedrock.js'
import { WEEK_DAYS } from '../coach/checks.js'

export type ScriptedReply = ConverseResult | ((request: ConverseRequest) => ConverseResult)

/** Bedrock fake that answers from a script and records every request it received. */
export function scriptedBedrock(
  replies: ScriptedReply[],
): BedrockClient & { requests: ConverseRequest[] } {
  const requests: ConverseRequest[] = []
  return {
    requests,
    async converse(request) {
      requests.push(structuredClone(request))
      const reply = replies[requests.length - 1]
      if (!reply) throw new Error(`no scripted reply for Bedrock call ${requests.length}`)
      return typeof reply === 'function' ? reply(request) : reply
    },
  }
}

export function toolCall(name: string, input: unknown, toolUseId = `call-${name}`): ConverseResult {
  return {
    stopReason: 'tool_use',
    toolUses: [{ toolUseId, name, input }],
    usage: { inputTokens: 100, outputTokens: 10 },
  }
}

export function answer(value: unknown): ConverseResult {
  return {
    stopReason: 'end_turn',
    outputText: typeof value === 'string' ? value : JSON.stringify(value),
    usage: { inputTokens: 200, outputTokens: 50 },
  }
}

export function weekPlan(restDay: (typeof WEEK_DAYS)[number] | null = 'Sun', minutes = 15) {
  return WEEK_DAYS.map((day) =>
    day === restDay
      ? { day, activity: { kind: 'rest' as const }, target: 'Rest and stretch', minutes: 10 }
      : { day, activity: { kind: 'squat' as const }, target: '12 squats', minutes },
  )
}

export function validReport(sessionIds: string[]) {
  return {
    summary: 'A strong week of squats. Keep it up!',
    wins: ['Came back day after day'],
    focus: [{ area: 'Depth', why: 'Some reps stopped high', cue: 'Sit back like into a chair' }],
    weeklyPlan: weekPlan(),
    evidence: sessionIds.length ? [{ claim: 'Recent squat sessions', sessionIds }] : [],
  }
}

/** A session whose ULID id is minted when it ended, as the browser does. */
export function session(
  playerId: string,
  startedAtMs: number,
  score: Score = { kind: 'reps', reps: 10 },
  activity: Activity = { kind: 'squat' },
): SessionResult {
  const endedAtMs = startedAtMs + 5 * 60 * 1000
  return {
    id: asSessionId(ulid(endedAtMs)),
    playerId: asPlayerId(playerId),
    activity,
    score,
    startedAt: new Date(startedAtMs).toISOString(),
    endedAt: new Date(endedAtMs).toISOString(),
  }
}
