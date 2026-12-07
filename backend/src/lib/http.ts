import type { APIGatewayProxyResultV2 } from 'aws-lambda'

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization,content-type',
  'access-control-allow-methods': 'GET,POST,OPTIONS',
}

export function json(
  statusCode: number,
  body: unknown,
): APIGatewayProxyResultV2 {
  return {
    statusCode,
    headers: { 'content-type': 'application/json', ...CORS },
    body: JSON.stringify(body),
  }
}

export function noContent(): APIGatewayProxyResultV2 {
  return { statusCode: 204, headers: { ...CORS }, body: '' }
}

export function getFamilyId(event: {
  requestContext?: {
    authorizer?: unknown
  }
}): string | null {
  const authorizer = event.requestContext?.authorizer as
    | { jwt?: { claims?: Record<string, unknown> } }
    | undefined
  const sub = authorizer?.jwt?.claims?.sub
  return typeof sub === 'string' && sub.length > 0 ? sub : null
}
