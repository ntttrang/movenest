export const FAMILY_ROUTES = [
  'GET /players',
  'GET /sessions',
  'GET /families/{familyId}/export',
] as const

/** Every FAMILY_ROUTE sits behind the Cognito JWT authorizer. It proves who the caller is, not which family they may read. */
export const PUBLIC_ROUTES = ['GET /health'] as const
