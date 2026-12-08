import { Logger } from '@aws-lambda-powertools/logger'
import { Metrics, MetricUnit } from '@aws-lambda-powertools/metrics'
import type { Context } from 'aws-lambda'

export const METRIC_NAMESPACE = 'MoveNest'

export function createApiLogger(): Logger {
  return new Logger({ serviceName: 'movenest-api' })
}

export function createCoachLogger(): Logger {
  return new Logger({ serviceName: 'movenest-coach' })
}

export function createApiMetrics(): Metrics {
  return new Metrics({ namespace: METRIC_NAMESPACE, serviceName: 'api' })
}

export function createCoachMetrics(): Metrics {
  return new Metrics({ namespace: METRIC_NAMESPACE, serviceName: 'coachWorker' })
}

/** Bind the Lambda request id so every log line carries a correlation id. */
export function bindRequestContext(
  logger: Logger,
  context: Context,
  extra: Record<string, string | number | boolean | undefined> = {},
): string {
  const correlationId = context.awsRequestId
  logger.addContext(context)
  logger.appendKeys({ correlationId, ...extra })
  return correlationId
}

export function recordSessionsSaved(metrics: Metrics, count = 1): void {
  metrics.addMetric('SessionsSaved', MetricUnit.Count, count)
}

export function recordPlayMix(metrics: Metrics, family: string): void {
  metrics.addDimension('family', family)
  metrics.addMetric('PlayMix', MetricUnit.Count, 1)
}

export function recordClientFps(metrics: Metrics, tier: 'gpu' | 'cpu', fps: number): void {
  metrics.addDimension('tier', tier)
  metrics.addMetric('ClientFps', MetricUnit.Count, fps)
}

export function recordPairingStarted(metrics: Metrics): void {
  metrics.addMetric('PairingStarted', MetricUnit.Count, 1)
}

export function recordPairingConnected(metrics: Metrics): void {
  metrics.addMetric('PairingConnected', MetricUnit.Count, 1)
}

export function recordQuotaRejection(metrics: Metrics): void {
  metrics.addMetric('CoachQuotaRejected', MetricUnit.Count, 1)
}

export function recordCoachLatency(metrics: Metrics, latencyMs: number): void {
  metrics.addMetric('CoachLatencyMs', MetricUnit.Milliseconds, latencyMs)
}

export function recordBedrockTokens(
  metrics: Metrics,
  inputTokens: number,
  outputTokens: number,
): void {
  metrics.addMetric('BedrockInputTokens', MetricUnit.Count, inputTokens)
  metrics.addMetric('BedrockOutputTokens', MetricUnit.Count, outputTokens)
}

export function recordCoachFailure(metrics: Metrics): void {
  metrics.addMetric('CoachJobFailed', MetricUnit.Count, 1)
}

export function recordCoachSuccess(metrics: Metrics): void {
  metrics.addMetric('CoachJobSucceeded', MetricUnit.Count, 1)
}

export { MetricUnit }
