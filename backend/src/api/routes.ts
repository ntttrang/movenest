/**
 * HTTP API route keys. The CDK stack creates exactly these routes and the
 * router has one handler per key, so the two cannot drift apart.
 */
export const FAMILY_ROUTES = [
  'GET /players',
  'POST /players',
  'GET /sessions',
  'POST /sessions',
  'POST /sessions/{id}/recording-url',
  'GET /sessions/{id}/recording-url',
  'GET /leaderboard',
  'POST /matches',
  'GET /matches',
  'POST /coach/reports',
  'GET /coach/reports/{jobId}',
  'POST /coach/plan-lab',
  'GET /coach/plan-lab/{jobId}',
  'POST /telemetry',
] as const

/** Routes served without the Cognito JWT authorizer. */
export const PUBLIC_ROUTES = ['GET /health'] as const

export type FamilyRouteKey = (typeof FAMILY_ROUTES)[number]

export function isFamilyRoute(routeKey: string): routeKey is FamilyRouteKey {
  return (FAMILY_ROUTES as readonly string[]).includes(routeKey)
}

export function splitRouteKey(routeKey: string): { method: string; path: string } {
  const [method = '', path = ''] = routeKey.split(' ')
  return { method, path }
}
