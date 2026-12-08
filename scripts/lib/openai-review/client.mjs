/**
 * Thin Responses API client (injectable for tests).
 */

export const RETRYABLE_STATUS = new Set([408, 409, 429, 500, 502, 503, 504])

/** Distinct error when the overall call deadline is spent (vs retryable per-attempt timeouts). */
export class OpenAIDeadlineError extends Error {
  constructor(message = 'OpenAI call deadline exceeded') {
    super(message)
    this.name = 'OpenAIDeadlineError'
  }
}

export function isOpenAIDeadlineError(err) {
  return (
    err instanceof OpenAIDeadlineError ||
    err?.name === 'OpenAIDeadlineError' ||
    /^OpenAI call deadline exceeded/i.test(String(err?.message || ''))
  )
}

function isAbortTimeoutError(err) {
  const name = String(err?.name || '')
  const msg = String(err?.message || err || '')
  return (
    name === 'TimeoutError' ||
    name === 'AbortError' ||
    /aborted|timed out|timeout/i.test(msg)
  )
}

export function extractOutputText(response) {
  if (typeof response?.output_text === 'string' && response.output_text.trim()) {
    return response.output_text.trim()
  }
  const parts = []
  for (const item of response?.output ?? []) {
    if (item?.type !== 'message' || !Array.isArray(item.content)) continue
    for (const content of item.content) {
      if (content?.type === 'output_text' && typeof content.text === 'string') {
        parts.push(content.text)
      }
    }
  }
  return parts.join('\n').trim()
}

export function extractFunctionCalls(response) {
  return (response?.output ?? []).filter((item) => item?.type === 'function_call')
}

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/** Exponential backoff with up to +25% random jitter: ~2s, 4s, 8s… */
export function backoffMs(attempt, baseMs = 2000, random = Math.random) {
  const exp = baseMs * 2 ** Math.max(0, attempt - 1)
  return exp + Math.floor(random() * exp * 0.25)
}

/** Longest server-requested Retry-After we will honor (the call deadline still caps it). */
export const MAX_RETRY_AFTER_MS = 60_000

/**
 * @param {{ apiKey: string, fetchImpl?: typeof fetch, sleepImpl?: typeof sleep, now?: () => number }} opts
 */
export function createOpenAIClient(opts) {
  const fetchImpl = opts.fetchImpl || globalThis.fetch
  const sleepImpl = opts.sleepImpl || sleep
  const now = opts.now || (() => Date.now())
  const apiKey = opts.apiKey

  /**
   * @param {Record<string, unknown>} body
   * @param {{
   *   retryIncomplete?: boolean,
   *   maxAttempts?: number,
   *   perCallMs?: number,
   *   deadlineMs?: number,
   * }} [options]
   */
  async function createResponse(body, options = {}) {
    const retryIncomplete = options.retryIncomplete !== false
    const maxAttempts = options.maxAttempts ?? 4
    const perCallMs = options.perCallMs ?? 120_000
    const deadline =
      options.deadlineMs != null ? now() + options.deadlineMs : Infinity
    let maxOut = Number(body.max_output_tokens || 8_000)
    let incompleteRetried = false
    /** Accumulate usage across incomplete / transport retries for cost accounting. */
    const usageAcc = {
      input_tokens: 0,
      output_tokens: 0,
      total_tokens: 0,
      input_tokens_details: { cached_tokens: 0, cache_write_tokens: 0 },
      cache_write_tokens: 0,
    }
    const addUsage = (u) => {
      if (!u) return
      usageAcc.input_tokens += Number(u.input_tokens || 0)
      usageAcc.output_tokens += Number(u.output_tokens || 0)
      usageAcc.total_tokens += Number(
        u.total_tokens ||
          Number(u.input_tokens || 0) + Number(u.output_tokens || 0),
      )
      usageAcc.input_tokens_details.cached_tokens += Number(
        u.input_tokens_details?.cached_tokens || 0,
      )
      const writes = Number(
        u.cache_write_tokens || u.input_tokens_details?.cache_write_tokens || 0,
      )
      usageAcc.cache_write_tokens += writes
      usageAcc.input_tokens_details.cache_write_tokens += writes
    }

    for (let attempt = 1; ; attempt++) {
      const remaining = deadline - now()
      if (!(remaining > 0)) {
        throw new OpenAIDeadlineError()
      }
      const timeoutMs = Math.max(1_000, Math.min(perCallMs, remaining))
      const payload = { ...body, max_output_tokens: maxOut, store: false }

      let res
      let text
      try {
        res = await fetchImpl('https://api.openai.com/v1/responses', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${apiKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(timeoutMs),
        })
        // Body read can fail after headers (reset/timeout) — retry as transport.
        text = await res.text()
      } catch (err) {
        const left = deadline - now()
        // Per-attempt timeouts remain retryable while overall deadline remains.
        if (attempt < maxAttempts && left > 1_500) {
          await sleepImpl(Math.min(backoffMs(attempt), Math.max(0, left - 500)))
          continue
        }
        if (!(left > 0) || isAbortTimeoutError(err)) {
          throw new OpenAIDeadlineError(
            left > 0
              ? `OpenAI call deadline exceeded (${err?.message || err})`
              : 'OpenAI call deadline exceeded',
          )
        }
        throw err
      }

      let data
      try {
        data = JSON.parse(text)
      } catch {
        if (
          RETRYABLE_STATUS.has(res.status) &&
          attempt < maxAttempts &&
          remaining > 1_500
        ) {
          await sleepImpl(Math.min(backoffMs(attempt), Math.max(0, remaining - 500)))
          continue
        }
        throw new Error(`OpenAI non-JSON (${res.status}): ${text.slice(0, 400)}`)
      }

      if (!res.ok) {
        if (
          RETRYABLE_STATUS.has(res.status) &&
          attempt < maxAttempts &&
          remaining > 1_500
        ) {
          const raHeader =
            typeof res.headers?.get === 'function'
              ? res.headers.get('retry-after')
              : null
          const ra = Number(raHeader) * 1000
          const wait =
            Number.isFinite(ra) && ra > 0 ? Math.min(ra, MAX_RETRY_AFTER_MS) : backoffMs(attempt)
          await sleepImpl(Math.min(wait, Math.max(0, remaining - 500)))
          continue
        }
        throw new Error(`OpenAI HTTP ${res.status}: ${JSON.stringify(data)}`)
      }

      if (data.status && data.status !== 'completed') {
        const reason = data.incomplete_details?.reason || data.status
        // Only retry incompletes caused by output-token cap — not content_filter etc.
        if (
          retryIncomplete &&
          !incompleteRetried &&
          reason === 'max_output_tokens'
        ) {
          addUsage(data.usage)
          incompleteRetried = true
          maxOut = Math.min(maxOut * 2, 64_000)
          continue
        }
        throw new Error(
          `OpenAI incomplete status=${data.status} reason=${reason}`,
        )
      }
      addUsage(data.usage)
      return {
        ...data,
        usage: {
          input_tokens: usageAcc.input_tokens,
          output_tokens: usageAcc.output_tokens,
          total_tokens: usageAcc.total_tokens,
          cache_write_tokens: usageAcc.cache_write_tokens,
          input_tokens_details: {
            cached_tokens: usageAcc.input_tokens_details.cached_tokens,
            cache_write_tokens: usageAcc.input_tokens_details.cache_write_tokens,
          },
        },
      }
    }
  }

  return { createResponse }
}
