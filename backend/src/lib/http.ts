import type { APIGatewayProxyStructuredResultV2 } from 'aws-lambda'
import type { z } from 'zod'

/**
 * API Gateway's CORS config answers preflights; these headers cover direct
 * Lambda responses. Bearer tokens (no cookies) make a wildcard origin safe.
 */
const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization,content-type',
  'access-control-allow-methods': 'GET,POST,OPTIONS',
}

export type ApiResult = APIGatewayProxyStructuredResultV2

export function json(statusCode: number, body: unknown): ApiResult {
  return {
    statusCode,
    headers: { 'content-type': 'application/json', ...CORS },
    body: JSON.stringify(body),
  }
}

/** Thrown by boundary parsing; the router turns it into a response. */
export class HttpError extends Error {
  readonly status: number
  readonly body: Record<string, unknown>

  constructor(status: number, body: Record<string, unknown>) {
    super(String(body.error ?? status))
    this.status = status
    this.body = body
  }
}

export function parseWith<S extends z.ZodType>(schema: S, value: unknown): z.output<S> {
  const result = schema.safeParse(value)
  if (!result.success) {
    throw new HttpError(400, { error: 'invalid_request', issues: result.error.issues })
  }
  return result.data
}

export function parseJsonBody(body: string | undefined, isBase64Encoded: boolean): unknown {
  if (!body) return undefined
  const raw = isBase64Encoded ? Buffer.from(body, 'base64').toString('utf8') : body
  try {
    return JSON.parse(raw)
  } catch {
    throw new HttpError(400, { error: 'invalid_json' })
  }
}

/** The JWT authorizer puts verified claims here; `sub` is the family id. */
export function getFamilyId(event: { requestContext: unknown }): string | null {
  const ctx = event.requestContext as {
    authorizer?: { jwt?: { claims?: Record<string, unknown> } }
  }
  const sub = ctx.authorizer?.jwt?.claims?.sub
  return typeof sub === 'string' && sub.length > 0 ? sub : null
}
