import { randomUUID } from 'node:crypto'

/** Per-run unguessable marker used to fence every piece of PR-author-controlled text. */
export function newUntrustedTag() {
  return randomUUID()
}

/**
 * Fence untrusted text with a per-run nonce so authors cannot close the fence early.
 * Any occurrence of the nonce inside the content is stripped, and so are look-alike
 * fence lines, so content cannot forge or terminate a fence.
 * @param {string} label
 * @param {string} content
 * @param {string} [tag]
 */
export function wrapUntrusted(label, content, tag = newUntrustedTag()) {
  const safeLabel = String(label ?? '').replace(/[^A-Za-z0-9_.:/-]/g, '_').slice(0, 60)
  const safe = String(content ?? '')
    .split(tag)
    .join('[stripped]')
    .replace(/<\/?untrusted\b[^>]*>/gi, '[stripped-fence]')
  return [
    `<untrusted id="${tag}" label="${safeLabel}">`,
    safe,
    `</untrusted id="${tag}">`,
  ].join('\n')
}

/** Cap author-controlled PR body so the investigate budget stays for tools. */
export function truncatePrBody(body, maxChars = 4_000) {
  const text = String(body ?? '')
  if (text.length <= maxChars) return text
  return `${text.slice(0, maxChars)}\n… truncated ${text.length - maxChars} chars from PR body`
}
