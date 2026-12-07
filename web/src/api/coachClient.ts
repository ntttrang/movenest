import {
  CoachReportSchema,
  type CoachReport,
  type Job,
  type PlanLabResult,
} from '@movenest/shared'
import type { TokenProvider } from '../storage/ApiSessionStore'

export class CoachApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message)
    this.name = 'CoachApiError'
  }
}

async function authHeaders(getToken: TokenProvider): Promise<HeadersInit> {
  const token = await getToken()
  if (!token) throw new CoachApiError('Not signed in', 401)
  return {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  }
}

export async function requestCoachReport(
  baseUrl: string,
  getToken: TokenProvider,
  playerId: string,
  days = 14,
): Promise<string> {
  const res = await fetch(`${baseUrl}/coach/reports`, {
    method: 'POST',
    headers: await authHeaders(getToken),
    body: JSON.stringify({ playerId, days }),
  })
  if (res.status === 429) {
    throw new CoachApiError('Daily coach quota exceeded. Try again tomorrow.', 429)
  }
  if (!res.ok) {
    throw new CoachApiError(`Coach request failed (${res.status})`, res.status)
  }
  const data = (await res.json()) as { jobId: string }
  return data.jobId
}

export async function requestPlanLab(
  baseUrl: string,
  getToken: TokenProvider,
  playerId: string,
  days = 21,
): Promise<string> {
  const res = await fetch(`${baseUrl}/coach/plan-lab`, {
    method: 'POST',
    headers: await authHeaders(getToken),
    body: JSON.stringify({ playerId, days }),
  })
  if (res.status === 429) {
    throw new CoachApiError('Daily coach quota exceeded. Try again tomorrow.', 429)
  }
  if (!res.ok) {
    throw new CoachApiError(`Plan Lab request failed (${res.status})`, res.status)
  }
  const data = (await res.json()) as { jobId: string }
  return data.jobId
}

export async function pollJob<T>(
  baseUrl: string,
  getToken: TokenProvider,
  kind: 'reports' | 'plan-lab',
  jobId: string,
): Promise<Job<T>> {
  const res = await fetch(`${baseUrl}/coach/${kind}/${jobId}`, {
    headers: await authHeaders(getToken),
  })
  if (!res.ok) {
    throw new CoachApiError(`Job poll failed (${res.status})`, res.status)
  }
  // Router returns publicJob(...) at the top level (not wrapped in `{ job }`).
  return (await res.json()) as Job<T>
}

export async function waitForCoachReport(
  baseUrl: string,
  getToken: TokenProvider,
  jobId: string,
  opts?: { intervalMs?: number; timeoutMs?: number },
): Promise<CoachReport> {
  const intervalMs = opts?.intervalMs ?? 1000
  const timeoutMs = opts?.timeoutMs ?? 45_000
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    const job = await pollJob<CoachReport>(baseUrl, getToken, 'reports', jobId)
    if (job.status === 'done') {
      return CoachReportSchema.parse(job.result) as CoachReport
    }
    if (job.status === 'failed') {
      throw new CoachApiError(job.error || 'Coach job failed', 500)
    }
    await new Promise((r) => setTimeout(r, intervalMs))
  }
  throw new CoachApiError('Coach timed out', 504)
}

export async function waitForPlanLab(
  baseUrl: string,
  getToken: TokenProvider,
  jobId: string,
  opts?: { intervalMs?: number; timeoutMs?: number },
): Promise<PlanLabResult> {
  const intervalMs = opts?.intervalMs ?? 1000
  const timeoutMs = opts?.timeoutMs ?? 60_000
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    const job = await pollJob<PlanLabResult>(baseUrl, getToken, 'plan-lab', jobId)
    if (job.status === 'done') return job.result
    if (job.status === 'failed') {
      throw new CoachApiError(job.error || 'Plan Lab failed', 500)
    }
    await new Promise((r) => setTimeout(r, intervalMs))
  }
  throw new CoachApiError('Plan Lab timed out', 504)
}
