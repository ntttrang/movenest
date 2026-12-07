/**
 * Thin Responses API client (injectable for tests).
 */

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

/**
 * @param {{ apiKey: string, fetchImpl?: typeof fetch }} opts
 */
export function createOpenAIClient(opts) {
  const fetchImpl = opts.fetchImpl || globalThis.fetch
  const apiKey = opts.apiKey

  /**
   * @param {Record<string, unknown>} body
   * @param {{ retryIncomplete?: boolean }} [options]
   */
  async function createResponse(body, options = {}) {
    const retryIncomplete = options.retryIncomplete !== false
    let maxOut = Number(body.max_output_tokens || 8_000)
    let attempt = 0
    for (;;) {
      attempt += 1
      const payload = { ...body, max_output_tokens: maxOut, store: false }
      const res = await fetchImpl('https://api.openai.com/v1/responses', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      })
      const text = await res.text()
      let data
      try {
        data = JSON.parse(text)
      } catch {
        throw new Error(`OpenAI non-JSON (${res.status}): ${text.slice(0, 400)}`)
      }
      if (!res.ok) {
        throw new Error(`OpenAI HTTP ${res.status}: ${JSON.stringify(data)}`)
      }
      if (data.status && data.status !== 'completed') {
        const reason = data.incomplete_details?.reason || data.status
        if (
          retryIncomplete &&
          attempt === 1 &&
          (reason === 'max_output_tokens' || data.status === 'incomplete')
        ) {
          maxOut = Math.min(maxOut * 2, 64_000)
          continue
        }
        throw new Error(
          `OpenAI incomplete status=${data.status} reason=${reason}`,
        )
      }
      return data
    }
  }

  return { createResponse }
}
