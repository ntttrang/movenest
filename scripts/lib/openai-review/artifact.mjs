/**
 * Schema check for the no-secret checks artifact.
 * A valid manifest is data. Callers must not execute it.
 */

const MAX_BYTES = 256 * 1024

export function validateReviewArtifact(raw, opts = {}) {
  const maxBytes = opts.maxBytes || MAX_BYTES
  const text = typeof raw === 'string' ? raw : JSON.stringify(raw ?? '')
  if (Buffer.byteLength(text) > maxBytes) return { ok: false, reason: 'manifest too large' }
  let data
  try {
    data = typeof raw === 'string' ? JSON.parse(raw) : raw
  } catch {
    return { ok: false, reason: 'manifest is not JSON' }
  }
  if (!data || typeof data !== 'object') return { ok: false, reason: 'manifest is not an object' }
  if (data.version !== 1) return { ok: false, reason: 'unsupported manifest version' }
  if (!/^[0-9]+$/.test(String(data.pr_number ?? ''))) return { ok: false, reason: 'pr number must be digits' }
  if (!/^[0-9a-f]{40}$/.test(String(data.head_sha ?? ''))) return { ok: false, reason: 'head sha must be 40 hex chars' }
  if (data.review_mode !== 'full' && data.review_mode !== 'incremental') {
    return { ok: false, reason: 'review mode must be full or incremental' }
  }
  const tier = data.tier_hint == null || data.tier_hint === '' ? '' : String(data.tier_hint)
  if (tier !== '' && tier !== 'deep') return { ok: false, reason: 'tier hint must be empty or deep' }
  const base = /^[0-9a-f]{40}$/.test(String(data.base_sha || '')) ? String(data.base_sha) : ''
  return {
    ok: true,
    manifest: {
      version: 1,
      pr_number: String(data.pr_number),
      head_sha: String(data.head_sha),
      review_mode: data.review_mode,
      tier_hint: tier,
      event_name: String(data.event_name || '').slice(0, 40),
      base_sha: base,
    },
  }
}

/**
 * The checks artifact is written by a job that can run a pull request's workflow
 * file. Identity fields in that artifact are untrusted. For `pull_request`, the
 * manifest must name a pull request GitHub attached to the completed checks run.
 * Comment and dispatch runs are accepted only when that checks workflow ran from
 * the default branch (GitHub uses the default-branch file for those events).
 *
 * @param {{ pr_number: string, head_sha: string }} manifest
 * @param {{ event?: string, head_branch?: string, default_branch?: string, pull_requests?: any[] }} run
 */
export function bindManifestToRun(manifest, run) {
  const event = String(run?.event || '')
  const headBranch = String(run?.head_branch || '')
  const defaultBranch = String(run?.default_branch || 'main')
  const pulls = Array.isArray(run?.pull_requests) ? run.pull_requests : []
  if (event === 'pull_request') {
    const match = pulls.some(
      (pr) =>
        String(pr?.number ?? '') === String(manifest?.pr_number ?? '') &&
        String(pr?.head?.sha ?? '') === String(manifest?.head_sha ?? ''),
    )
    if (!match) {
      return {
        ok: false,
        reason:
          'manifest PR is not a pull request that completed this checks run; skipping credentialed review',
      }
    }
    return { ok: true }
  }
  if (event === 'issue_comment' || event === 'pull_request_review_comment' || event === 'workflow_dispatch') {
    if (!headBranch || headBranch !== defaultBranch) {
      return {
        ok: false,
        reason: `checks workflow ran from ${headBranch || 'an unknown branch'}, not ${defaultBranch}; skipping credentialed review`,
      }
    }
    return { ok: true }
  }
  return { ok: false, reason: `unexpected checks event ${event || 'missing'}; skipping credentialed review` }
}
