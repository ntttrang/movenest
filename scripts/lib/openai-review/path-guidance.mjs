/**
 * Path-focused review guidance (mirrors .coderabbit.yaml path_instructions).
 * Kept as data so the agent does not need a YAML parser at runtime.
 */

export const PATH_GUIDANCE = [
  {
    test: (p) => /^web\/src\/engine\//.test(p),
    text: `web/src/engine/** — pose/motion math: joint angles, hysteresis, thresholds, left/right mirroring, two-player identity, per-frame performance. Prefer behavioral regressions over cosmetic refactors. For changed exports, grep callers and open matching __tests__.`,
  },
  {
    test: (p) => /^backend\/src\//.test(p),
    text: `backend/src/** — Lambda auth (Cognito/IAM), least privilege, input validation, DynamoDB keys/pagination/conditionals/idempotency. Flag secrets, over-broad IAM, and error leaks. For changed routes, open the authorizer and validation helpers.`,
  },
  {
    test: (p) => /^backend\/lib\//.test(p),
    text: `backend/lib/** — CDK cost (capacity, log retention, Bedrock quotas), least-privilege IAM, no public buckets / open CloudFront-API policies, alarms on critical paths.`,
  },
  {
    test: (p) =>
      /\.(test|spec)\.(ts|tsx|js|mjs)$/.test(p) || /\/__tests__\//.test(p),
    text: `tests — assert observable behavior/contracts, not private implementation. Prefer edge/failure paths over brittle mock-call counting.`,
  },
]

/** @param {string[]} files */
export function pathGuidanceForFiles(files) {
  const matched = []
  const seen = new Set()
  for (const file of files || []) {
    for (const g of PATH_GUIDANCE) {
      if (!g.test(file) || seen.has(g.text)) continue
      seen.add(g.text)
      matched.push(g.text)
    }
  }
  return matched.join('\n\n')
}
