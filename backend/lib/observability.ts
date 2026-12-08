import * as cdk from 'aws-cdk-lib'
import * as cloudwatch from 'aws-cdk-lib/aws-cloudwatch'
import * as cw_actions from 'aws-cdk-lib/aws-cloudwatch-actions'
import * as apigwv2 from 'aws-cdk-lib/aws-apigatewayv2'
import * as lambda from 'aws-cdk-lib/aws-lambda'
import * as sns from 'aws-cdk-lib/aws-sns'
import * as subs from 'aws-cdk-lib/aws-sns-subscriptions'
import { Construct } from 'constructs'
import { METRIC_NAMESPACE } from '../src/lib/observability.js'

export interface MoveNestObservabilityProps {
  budgetEmail: string
  apiFunction: lambda.IFunction
  coachWorker: lambda.IFunction
  httpApi: apigwv2.HttpApi
  /** Optional DLQ depth alarm when async invoke failures are captured. */
  coachDlqMetric?: cloudwatch.IMetric
}

/**
 * CloudWatch dashboard + SNS email alarms for MoveNest ops.
 * Custom EMF metrics are published by the Lambdas under the MoveNest namespace.
 */
export class MoveNestObservability extends Construct {
  readonly alertTopic: sns.Topic
  readonly dashboard: cloudwatch.Dashboard

  constructor(scope: Construct, id: string, props: MoveNestObservabilityProps) {
    super(scope, id)

    this.alertTopic = new sns.Topic(this, 'AlertTopic', {
      displayName: 'MoveNest alerts',
      enforceSSL: true,
    })
    this.alertTopic.addSubscription(new subs.EmailSubscription(props.budgetEmail))

    const alarmAction = new cw_actions.SnsAction(this.alertTopic)

    const apiErrors = props.apiFunction.metricErrors({
      period: cdk.Duration.minutes(5),
      statistic: 'Sum',
    })
    const apiErrorAlarm = new cloudwatch.Alarm(this, 'ApiLambdaErrors', {
      alarmDescription: 'MoveNest api Lambda errors > 0 in 5 minutes',
      metric: apiErrors,
      threshold: 1,
      evaluationPeriods: 1,
      datapointsToAlarm: 1,
      treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
    })
    apiErrorAlarm.addAlarmAction(alarmAction)

    const coachErrors = props.coachWorker.metricErrors({
      period: cdk.Duration.minutes(5),
      statistic: 'Sum',
    })
    const coachErrorAlarm = new cloudwatch.Alarm(this, 'CoachLambdaErrors', {
      alarmDescription: 'MoveNest coachWorker Lambda errors > 0 in 5 minutes',
      metric: coachErrors,
      threshold: 1,
      evaluationPeriods: 1,
      datapointsToAlarm: 1,
      treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
    })
    coachErrorAlarm.addAlarmAction(alarmAction)

    const coachThrottles = props.coachWorker.metricThrottles({
      period: cdk.Duration.minutes(5),
      statistic: 'Sum',
    })
    const coachThrottleAlarm = new cloudwatch.Alarm(this, 'CoachThrottles', {
      alarmDescription: 'MoveNest coachWorker throttles (reserved concurrency) > 0 in 5 minutes',
      metric: coachThrottles,
      threshold: 1,
      evaluationPeriods: 1,
      datapointsToAlarm: 1,
      treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
    })
    coachThrottleAlarm.addAlarmAction(alarmAction)

    // HTTP API 5xx via execution metrics (ApiId dimension).
    const api5xx = new cloudwatch.Metric({
      namespace: 'AWS/ApiGateway',
      metricName: '5xx',
      dimensionsMap: { ApiId: props.httpApi.apiId },
      statistic: 'Sum',
      period: cdk.Duration.minutes(5),
    })
    const api5xxAlarm = new cloudwatch.Alarm(this, 'Api5xx', {
      alarmDescription: 'MoveNest HTTP API 5xx > 5 in 5 minutes',
      metric: api5xx,
      threshold: 5,
      evaluationPeriods: 1,
      datapointsToAlarm: 1,
      treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
    })
    api5xxAlarm.addAlarmAction(alarmAction)

    const coachFailures = new cloudwatch.Metric({
      namespace: METRIC_NAMESPACE,
      metricName: 'CoachJobFailed',
      dimensionsMap: { service: 'coachWorker' },
      statistic: 'Sum',
      period: cdk.Duration.minutes(5),
    })
    const coachFailureAlarm = new cloudwatch.Alarm(this, 'CoachJobFailures', {
      alarmDescription: 'MoveNest Bedrock/coach job failures > 2 in 5 minutes',
      metric: coachFailures,
      threshold: 2,
      evaluationPeriods: 1,
      datapointsToAlarm: 1,
      treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
    })
    coachFailureAlarm.addAlarmAction(alarmAction)

    if (props.coachDlqMetric) {
      const dlqAlarm = new cloudwatch.Alarm(this, 'CoachDlqDepth', {
        alarmDescription: 'MoveNest coachWorker DLQ has visible messages',
        metric: props.coachDlqMetric,
        threshold: 1,
        evaluationPeriods: 1,
        datapointsToAlarm: 1,
        treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
      })
      dlqAlarm.addAlarmAction(alarmAction)
    }

    this.dashboard = new cloudwatch.Dashboard(this, 'Dashboard', {
      dashboardName: 'MoveNest',
    })

    this.dashboard.addWidgets(
      new cloudwatch.GraphWidget({
        title: 'API Lambda errors / duration',
        left: [apiErrors],
        right: [
          props.apiFunction.metricDuration({ period: cdk.Duration.minutes(5), statistic: 'p95' }),
        ],
        width: 12,
      }),
      new cloudwatch.GraphWidget({
        title: 'HTTP API 4xx / 5xx',
        left: [
          new cloudwatch.Metric({
            namespace: 'AWS/ApiGateway',
            metricName: '4xx',
            dimensionsMap: { ApiId: props.httpApi.apiId },
            statistic: 'Sum',
            period: cdk.Duration.minutes(5),
          }),
          api5xx,
        ],
        width: 12,
      }),
    )

    this.dashboard.addWidgets(
      new cloudwatch.GraphWidget({
        title: 'Coach worker errors / throttles / duration',
        left: [coachErrors, coachThrottles],
        right: [
          props.coachWorker.metricDuration({ period: cdk.Duration.minutes(5), statistic: 'p95' }),
        ],
        width: 12,
      }),
      new cloudwatch.GraphWidget({
        title: 'Coach latency + job outcomes',
        left: [
          new cloudwatch.Metric({
            namespace: METRIC_NAMESPACE,
            metricName: 'CoachLatencyMs',
            dimensionsMap: { service: 'coachWorker' },
            statistic: 'p95',
            period: cdk.Duration.minutes(5),
          }),
        ],
        right: [
          new cloudwatch.Metric({
            namespace: METRIC_NAMESPACE,
            metricName: 'CoachJobSucceeded',
            dimensionsMap: { service: 'coachWorker' },
            statistic: 'Sum',
            period: cdk.Duration.minutes(5),
          }),
          coachFailures,
        ],
        width: 12,
      }),
    )

    const inputTokens = new cloudwatch.Metric({
      namespace: METRIC_NAMESPACE,
      metricName: 'BedrockInputTokens',
      dimensionsMap: { service: 'coachWorker' },
      statistic: 'Sum',
      period: cdk.Duration.days(1),
    })
    const tokenAlarm = new cloudwatch.Alarm(this, 'BedrockInputTokensDaily', {
      alarmDescription: 'MoveNest Bedrock input tokens over 1 million in a day',
      metric: inputTokens,
      threshold: 1_000_000,
      evaluationPeriods: 1,
      treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
    })
    tokenAlarm.addAlarmAction(alarmAction)

    this.dashboard.addWidgets(
      new cloudwatch.GraphWidget({
        title: 'Play mix',
        left: ['party', 'arcade', 'exercise', 'workout', 'pose', 'flow'].map(
          (family) =>
            new cloudwatch.Metric({
              namespace: METRIC_NAMESPACE,
              metricName: 'PlayMix',
              dimensionsMap: { service: 'api', family },
              statistic: 'Sum',
              period: cdk.Duration.hours(1),
            }),
        ),
        width: 12,
      }),
    )

    this.dashboard.addWidgets(
      new cloudwatch.GraphWidget({
        title: 'Phone Cam',
        left: ['PairingStarted', 'PairingConnected'].map(
          (metricName) =>
            new cloudwatch.Metric({
              namespace: METRIC_NAMESPACE,
              metricName,
              dimensionsMap: { service: 'api' },
              statistic: 'Sum',
              period: cdk.Duration.hours(1),
            }),
        ),
        width: 12,
      }),
    )

    this.dashboard.addWidgets(
      new cloudwatch.GraphWidget({
        title: 'Bedrock token usage',
        left: [
          new cloudwatch.Metric({
            namespace: METRIC_NAMESPACE,
            metricName: 'BedrockInputTokens',
            dimensionsMap: { service: 'coachWorker' },
            statistic: 'Sum',
            period: cdk.Duration.minutes(5),
          }),
          new cloudwatch.Metric({
            namespace: METRIC_NAMESPACE,
            metricName: 'BedrockOutputTokens',
            dimensionsMap: { service: 'coachWorker' },
            statistic: 'Sum',
            period: cdk.Duration.minutes(5),
          }),
        ],
        width: 12,
      }),
      new cloudwatch.GraphWidget({
        title: 'Sessions saved / coach quota rejections',
        left: [
          new cloudwatch.Metric({
            namespace: METRIC_NAMESPACE,
            metricName: 'SessionsSaved',
            dimensionsMap: { service: 'api' },
            statistic: 'Sum',
            period: cdk.Duration.minutes(5),
          }),
          new cloudwatch.Metric({
            namespace: METRIC_NAMESPACE,
            metricName: 'CoachQuotaRejected',
            dimensionsMap: { service: 'api' },
            statistic: 'Sum',
            period: cdk.Duration.minutes(5),
          }),
        ],
        width: 12,
      }),
    )
  }
}
