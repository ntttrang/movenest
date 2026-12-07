/** Branded string IDs so PlayerId and SessionId cannot be swapped. */
export type Brand<T, B extends string> = T & { readonly __brand: B }

export type FamilyId = Brand<string, 'FamilyId'>
export type PlayerId = Brand<string, 'PlayerId'>
export type SessionId = Brand<string, 'SessionId'>
export type JobId = Brand<string, 'JobId'>
export type MatchId = Brand<string, 'MatchId'>

export function asFamilyId(value: string): FamilyId {
  return value as FamilyId
}

export function asPlayerId(value: string): PlayerId {
  return value as PlayerId
}

export function asSessionId(value: string): SessionId {
  return value as SessionId
}

export function asJobId(value: string): JobId {
  return value as JobId
}

export function asMatchId(value: string): MatchId {
  return value as MatchId
}
