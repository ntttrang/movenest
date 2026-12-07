import * as fs from 'node:fs'
import * as path from 'node:path'
import { fileURLToPath } from 'node:url'
import * as cdk from 'aws-cdk-lib'
import { Validations } from 'aws-cdk-lib'
import * as apigwv2 from 'aws-cdk-lib/aws-apigatewayv2'
import { HttpUserPoolAuthorizer } from 'aws-cdk-lib/aws-apigatewayv2-authorizers'
import { HttpLambdaIntegration } from 'aws-cdk-lib/aws-apigatewayv2-integrations'
import * as budgets from 'aws-cdk-lib/aws-budgets'
import * as cloudfront from 'aws-cdk-lib/aws-cloudfront'
import * as origins from 'aws-cdk-lib/aws-cloudfront-origins'
import * as cognito from 'aws-cdk-lib/aws-cognito'
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb'
import * as iam from 'aws-cdk-lib/aws-iam'
import * as lambda from 'aws-cdk-lib/aws-lambda'
import { NodejsFunction } from 'aws-cdk-lib/aws-lambda-nodejs'
import * as logs from 'aws-cdk-lib/aws-logs'
import * as s3 from 'aws-cdk-lib/aws-s3'
import * as s3deploy from 'aws-cdk-lib/aws-s3-deployment'
import * as sqs from 'aws-cdk-lib/aws-sqs'
import * as lambda_destinations from 'aws-cdk-lib/aws-lambda-destinations'
import type { IConstruct } from 'constructs'
import { Construct } from 'constructs'
import { FAMILY_ROUTES, PAIR_ROUTES, PUBLIC_ROUTES, splitRouteKey } from '../src/api/routes.js'
import { DEFAULT_MAX_TOKENS } from '../src/coach/bedrock.js'
import { MAX_RECORDING_BYTES } from '../src/lib/recordings.js'
import { MoveNestObservability } from './observability.js'

const backendDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')

export interface MoveNestStackProps extends cdk.StackProps {
  budgetEmail: string
  githubOwner: string
  githubRepo: string
  modelId: string
  /** Reuse an account's existing GitHub OIDC provider (only one per URL is allowed). */
  githubOidcProviderArn?: string
  /** Built web app; skipped (config.json only) when the directory is missing. */
  webDistDir?: string
}

/** Strips a cross-Region inference profile prefix (global., apac., us., ...) to get the model id. */
export function foundationModelId(modelId: string): string {
  return modelId.replace(/^(global|apac|us|eu|jp|au|ca|us-gov)\./, '')
}

/** Records a cdk-nag acknowledgement on one construct and everything under it. */
function acknowledge(scope: IConstruct, rules: Record<string, string>): void {
  for (const [id, reason] of Object.entries(rules)) {
    Validations.of(scope).acknowledge({ id: `AwsSolutions-${id}`, reason })
  }
}

const BASIC_EXECUTION_ROLE =
  'AWSLambdaBasicExecutionRole grants only CloudWatch Logs writes for this function.'

export class MoveNestStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props: MoveNestStackProps) {
    super(scope, id, props)

    // --- Cost guardrail: $10/month, email at 50% and 80% actual, 100% forecast ---
    const alert = (notificationType: 'ACTUAL' | 'FORECASTED', threshold: number) => ({
      notification: {
        notificationType,
        comparisonOperator: 'GREATER_THAN',
        threshold,
        thresholdType: 'PERCENTAGE',
      },
      subscribers: [{ subscriptionType: 'EMAIL', address: props.budgetEmail }],
    })
    new budgets.CfnBudget(this, 'MonthlyBudget', {
      budget: {
        budgetName: 'MoveNest-Monthly',
        budgetType: 'COST',
        timeUnit: 'MONTHLY',
        budgetLimit: { amount: 10, unit: 'USD' },
      },
      notificationsWithSubscribers: [alert('ACTUAL', 50), alert('ACTUAL', 80), alert('FORECASTED', 100)],
    })

    // --- GitHub Actions deploy role: OIDC from main only, may only assume CDK bootstrap roles ---
    const githubOidc = props.githubOidcProviderArn
      ? iam.OidcProviderNative.fromOidcProviderArn(this, 'GitHubOidc', props.githubOidcProviderArn)
      : new iam.OidcProviderNative(this, 'GitHubOidc', {
          url: 'https://token.actions.githubusercontent.com',
          clientIds: ['sts.amazonaws.com'],
        })
    const deployRole = new iam.Role(this, 'GitHubDeployRole', {
      roleName: 'movenest-gha-deploy',
      description: 'GitHub Actions deploy role for MoveNest (OIDC, main branch only)',
      assumedBy: new iam.WebIdentityPrincipal(githubOidc.oidcProviderArn, {
        StringEquals: {
          'token.actions.githubusercontent.com:aud': 'sts.amazonaws.com',
          'token.actions.githubusercontent.com:sub': `repo:${props.githubOwner}/${props.githubRepo}:ref:refs/heads/main`,
        },
      }),
      inlinePolicies: {
        AssumeCdkBootstrapRoles: new iam.PolicyDocument({
          statements: [
            new iam.PolicyStatement({
              actions: ['sts:AssumeRole', 'sts:TagSession'],
              resources: [`arn:${this.partition}:iam::${this.account}:role/cdk-hnb659fds-*`],
            }),
          ],
        }),
      },
    })
    acknowledge(deployRole, {
      IAM5: 'cdk-hnb659fds-* matches exactly the CDK bootstrap roles (deploy, file/image publishing, lookup); the role can do nothing else.',
    })

    // --- Web hosting: private bucket behind CloudFront Origin Access Control ---
    const webBucket = new s3.Bucket(this, 'WebBucket', {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      encryption: s3.BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
      autoDeleteObjects: true,
    })
    const distribution = new cloudfront.Distribution(this, 'WebDistribution', {
      defaultBehavior: {
        origin: origins.S3BucketOrigin.withOriginAccessControl(webBucket),
        viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
      },
      defaultRootObject: 'index.html',
    })
    acknowledge(distribution, {
      CFR1: 'Public portfolio demo; no geo restriction wanted.',
      CFR2: 'WAF costs more than the demo budget; API throttling, the coach quota and the budget alarm bound abuse.',
      CFR3: 'CloudFront standard logs need an ACL-enabled log bucket; not worth it for a static demo site.',
      CFR4: 'Uses the default *.cloudfront.net certificate, whose TLS policy cannot be raised. A custom domain with TLSv1.2_2021 is the follow-up.',
    })
    acknowledge(webBucket, {
      S1: 'Static assets only, served through CloudFront; server access logs add a bucket and cost for no demo value.',
    })

    // --- Identity: one Cognito login per family; `sub` is the familyId ---
    const userPool = new cognito.UserPool(this, 'FamilyPool', {
      selfSignUpEnabled: true,
      signInAliases: { email: true },
      autoVerify: { email: true },
      passwordPolicy: {
        minLength: 8,
        requireLowercase: true,
        requireUppercase: true,
        requireDigits: true,
        requireSymbols: true,
      },
      accountRecovery: cognito.AccountRecovery.EMAIL_ONLY,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
    })
    const userPoolClient = userPool.addClient('WebClient', {
      authFlows: { userSrp: true, userPassword: true },
      generateSecret: false,
      preventUserExistenceErrors: true,
    })
    acknowledge(userPool, {
      COG2: 'MFA would block kids and recruiters on a shared family TV; email + strong password is the demo tradeoff (PLAN.md open decision 4).',
      COG8: 'Plus feature plan is outside the $10 budget; Essentials keeps 10k MAU free.',
    })

    // --- Data: one on-demand table, PK = FAMILY#<sub> ---
    const table = new dynamodb.Table(this, 'MoveNestTable', {
      partitionKey: { name: 'PK', type: dynamodb.AttributeType.STRING },
      sortKey: { name: 'SK', type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      timeToLiveAttribute: 'ttl',
      pointInTimeRecoverySpecification: { pointInTimeRecoveryEnabled: true },
      removalPolicy: cdk.RemovalPolicy.DESTROY,
    })

    // Skeleton landmarks only (never video), uploaded by presigned PUT and expired after 30 days.
    const recordings = new s3.Bucket(this, 'RecordingsBucket', {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      encryption: s3.BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      lifecycleRules: [{ expiration: cdk.Duration.days(30) }],
      cors: [
        {
          allowedMethods: [s3.HttpMethods.PUT],
          allowedOrigins: ['*'],
          allowedHeaders: ['content-type', 'content-encoding'],
        },
      ],
      removalPolicy: cdk.RemovalPolicy.DESTROY,
      autoDeleteObjects: true,
    })
    acknowledge(recordings, {
      S1: 'Short-lived (30-day) family recordings; access is only via presigned URLs scoped in code to the caller family.',
    })
    const familyRecordings = recordings.arnForObjects('families/*')

    // --- Lambdas ---
    const runtime = lambda.Runtime.NODEJS_24_X
    const lambdaAcks = {
      IAM4: BASIC_EXECUTION_ROLE,
      L1: 'Pinned to nodejs24.x, the newest LTS runtime verified in Lambda; bump deliberately.',
    }
    // Bundle the AWS SDK too, so Lambda runs the client versions the tests ran against.
    const bundling = { minify: true, sourceMap: true, externalModules: [] }
    const sourceMaps = { NODE_OPTIONS: '--enable-source-maps' }

    const coachDlq = new sqs.Queue(this, 'CoachDlq', {
      retentionPeriod: cdk.Duration.days(14),
      encryption: sqs.QueueEncryption.SQS_MANAGED,
      enforceSSL: true,
    })

    const coachWorker = new NodejsFunction(this, 'CoachWorker', {
      entry: path.join(backendDir, 'src/coach/handler.ts'),
      runtime,
      architecture: lambda.Architecture.ARM_64,
      memorySize: 512,
      // Timeout + maxEventAge stays under STALE_PENDING_MS (src/lib/jobs.ts) so lost jobs read as failed.
      timeout: cdk.Duration.minutes(3),
      maxEventAge: cdk.Duration.minutes(6),
      retryAttempts: 0,
      reservedConcurrentExecutions: 2,
      onFailure: new lambda_destinations.SqsDestination(coachDlq),
      environment: {
        TABLE_NAME: table.tableName,
        RECORDINGS_BUCKET: recordings.bucketName,
        MODEL_ID: props.modelId,
        MAX_TOKENS: String(DEFAULT_MAX_TOKENS),
        POWERTOOLS_SERVICE_NAME: 'coachWorker',
        POWERTOOLS_METRICS_NAMESPACE: 'MoveNest',
        ...sourceMaps,
      },
      logGroup: new logs.LogGroup(this, 'CoachWorkerLogs', {
        retention: logs.RetentionDays.TWO_WEEKS,
        removalPolicy: cdk.RemovalPolicy.DESTROY,
      }),
      bundling,
    })
    coachWorker.addToRolePolicy(
      new iam.PolicyStatement({
        sid: 'ReadFamilyDataWriteJobs',
        // PutItem is for JOB# items only; IAM cannot scope sort keys, so worker.ts enforces it.
        actions: ['dynamodb:GetItem', 'dynamodb:Query', 'dynamodb:PutItem'],
        resources: [table.tableArn],
      }),
    )
    coachWorker.addToRolePolicy(
      new iam.PolicyStatement({
        sid: 'ReadRecordings',
        actions: ['s3:GetObject'],
        resources: [familyRecordings],
      }),
    )
    coachWorker.addToRolePolicy(
      new iam.PolicyStatement({
        sid: 'ListRecordingsSoMissingKeysReturn404',
        actions: ['s3:ListBucket'],
        resources: [recordings.bucketArn],
      }),
    )
    const modelId = foundationModelId(props.modelId)
    coachWorker.addToRolePolicy(
      new iam.PolicyStatement({
        sid: 'InvokeCoachModel',
        actions: ['bedrock:InvokeModel'],
        resources: [
          `arn:${this.partition}:bedrock:${this.region}:${this.account}:inference-profile/${props.modelId}`,
          `arn:${this.partition}:bedrock:*::foundation-model/${modelId}`,
          `arn:${this.partition}:bedrock:::foundation-model/${modelId}`,
        ],
      }),
    )
    acknowledge(coachWorker, {
      ...lambdaAcks,
      IAM5: 'families/* is the per-family recordings prefix (the family id comes from the JWT at runtime). foundation-model in any Region is required because the global inference profile routes to whichever Region has capacity; the model id itself is pinned.',
    })

    const apiFn = new NodejsFunction(this, 'ApiFunction', {
      entry: path.join(backendDir, 'src/api/handler.ts'),
      runtime,
      architecture: lambda.Architecture.ARM_64,
      memorySize: 256,
      timeout: cdk.Duration.seconds(10),
      environment: {
        TABLE_NAME: table.tableName,
        RECORDINGS_BUCKET: recordings.bucketName,
        COACH_WORKER_NAME: coachWorker.functionName,
        DAILY_COACH_QUOTA: '5',
        POWERTOOLS_SERVICE_NAME: 'api',
        POWERTOOLS_METRICS_NAMESPACE: 'MoveNest',
        ...sourceMaps,
      },
      logGroup: new logs.LogGroup(this, 'ApiLogs', {
        retention: logs.RetentionDays.TWO_WEEKS,
        removalPolicy: cdk.RemovalPolicy.DESTROY,
      }),
      bundling,
    })
    apiFn.addToRolePolicy(
      new iam.PolicyStatement({
        sid: 'FamilyTableReadWrite',
        actions: ['dynamodb:GetItem', 'dynamodb:PutItem', 'dynamodb:UpdateItem', 'dynamodb:Query'],
        resources: [table.tableArn],
      }),
    )
    apiFn.addToRolePolicy(
      new iam.PolicyStatement({
        sid: 'PresignRecordingUploads',
        actions: ['s3:PutObject'],
        resources: [familyRecordings],
        conditions: {
          StringEquals: { 's3:x-amz-content-type': 'application/json' },
          NumericLessThanEquals: { 's3:content-length': MAX_RECORDING_BYTES },
        },
      }),
    )
    apiFn.addToRolePolicy(
      new iam.PolicyStatement({
        sid: 'PresignRecordingDownloads',
        actions: ['s3:GetObject'],
        resources: [familyRecordings],
      }),
    )
    apiFn.addToRolePolicy(
      new iam.PolicyStatement({
        sid: 'StartCoachJobs',
        actions: ['lambda:InvokeFunction'],
        resources: [coachWorker.functionArn],
      }),
    )
    acknowledge(apiFn, {
      ...lambdaAcks,
      IAM5: 'families/* is the per-family recordings prefix; router.ts presigns only families/<jwt sub>/sessions/<id>.json.gz.',
    })

    // --- HTTP API: Cognito JWT on every family route, stage-wide throttling, access logs ---
    const httpApi = new apigwv2.HttpApi(this, 'HttpApi', {
      apiName: 'movenest-api',
      createDefaultStage: false,
      corsPreflight: {
        allowHeaders: ['authorization', 'content-type'],
        allowMethods: [apigwv2.CorsHttpMethod.GET, apigwv2.CorsHttpMethod.POST],
        allowOrigins: ['*'],
        maxAge: cdk.Duration.days(1),
      },
    })
    const stage = new apigwv2.HttpStage(this, 'DefaultStage', {
      httpApi,
      stageName: '$default',
      autoDeploy: true,
      throttle: { rateLimit: 20, burstLimit: 40 },
      accessLogSettings: {
        destination: new apigwv2.LogGroupLogDestination(
          new logs.LogGroup(this, 'ApiAccessLogs', {
            retention: logs.RetentionDays.TWO_WEEKS,
            removalPolicy: cdk.RemovalPolicy.DESTROY,
          }),
        ),
      },
    })
    const integration = new HttpLambdaIntegration('ApiIntegration', apiFn)
    const authorizer = new HttpUserPoolAuthorizer('CognitoAuthorizer', userPool, {
      userPoolClients: [userPoolClient],
    })
    const addRoute = (routeKey: string, withAuth: boolean) => {
      const { method, path: routePath } = splitRouteKey(routeKey)
      return httpApi.addRoutes({
        path: routePath,
        methods: [method as apigwv2.HttpMethod],
        integration,
        authorizer: withAuth ? authorizer : undefined,
      })
    }
    for (const routeKey of FAMILY_ROUTES) addRoute(routeKey, true)
    for (const routeKey of PUBLIC_ROUTES) {
      for (const route of addRoute(routeKey, false)) {
        const reason =
          routeKey === 'GET /health'
            ? 'Unauthenticated health check; returns { ok: true } and reads no data.'
            : 'Phone Cam signaling. A 6-digit one-time code, a 10-minute TTL, and a 2 rps / 5 burst throttle guard the route. It never reads or writes family items.'
        acknowledge(route, { APIG4: reason })
      }
    }
    const cfnStage = stage.node.defaultChild as apigwv2.CfnStage
    const pairThrottle = { ThrottlingRateLimit: 2, ThrottlingBurstLimit: 5 }
    cfnStage.addPropertyOverride(
      'RouteSettings',
      Object.fromEntries(PAIR_ROUTES.map((routeKey) => [routeKey, pairThrottle])),
    )

    // --- Deploy the web app (when built) and the runtime config.json it reads ---
    const webDistDir = props.webDistDir ?? path.join(backendDir, '../web/dist')
    const sources = [
      s3deploy.Source.jsonData('config.json', {
        apiBaseUrl: httpApi.apiEndpoint,
        region: this.region,
        userPoolId: userPool.userPoolId,
        userPoolClientId: userPoolClient.userPoolClientId,
      }),
    ]
    if (fs.existsSync(webDistDir)) {
      sources.unshift(s3deploy.Source.asset(webDistDir))
    } else {
      cdk.Annotations.of(this).addInfo(`No web build at ${webDistDir}; deploying config.json only.`)
    }
    new s3deploy.BucketDeployment(this, 'DeployWeb', {
      sources,
      destinationBucket: webBucket,
      distribution,
      distributionPaths: ['/*'],
    })

    // CDK's own custom-resource Lambdas (BucketDeployment, autoDeleteObjects) are not ours to tune.
    for (const child of this.node.children) {
      if (/^Custom::(CDKBucketDeployment|S3AutoDeleteObjects)/.test(child.node.id)) {
        acknowledge(child, {
          IAM4: 'CDK-managed custom resource uses AWSLambdaBasicExecutionRole.',
          IAM5: 'CDK-managed custom resource needs object wildcards on the buckets it manages.',
          L1: 'Runtime is chosen by aws-cdk-lib for its custom resource.',
        })
      }
    }

    // Demo family credentials live in the SecureString /movenest/demo-family, created by
    // scripts/seed-demo.sh (docs/SETUP-AWS.md): CloudFormation cannot create SecureString values.

    const observability = new MoveNestObservability(this, 'Observability', {
      budgetEmail: props.budgetEmail,
      apiFunction: apiFn,
      coachWorker,
      httpApi,
      coachDlqMetric: coachDlq.metricApproximateNumberOfMessagesVisible({
        period: cdk.Duration.minutes(5),
        statistic: 'Sum',
      }),
    })
    acknowledge(observability.alertTopic, {
      SNS3: 'Alert emails go to the same operator address as the Budgets alarm; no producer publishes without SSL (enforceSSL).',
    })
    acknowledge(coachDlq, {
      SQS3: 'DLQ holds failed coach async invokes for operator inspection; no other consumers.',
    })

    new cdk.CfnOutput(this, 'CloudFrontURL', { value: `https://${distribution.distributionDomainName}` })
    new cdk.CfnOutput(this, 'ApiUrl', { value: httpApi.apiEndpoint })
    new cdk.CfnOutput(this, 'UserPoolId', { value: userPool.userPoolId })
    new cdk.CfnOutput(this, 'UserPoolClientId', { value: userPoolClient.userPoolClientId })
    new cdk.CfnOutput(this, 'TableName', { value: table.tableName })
    new cdk.CfnOutput(this, 'Region', { value: this.region })
    new cdk.CfnOutput(this, 'DeployRoleArn', { value: deployRole.roleArn })
    new cdk.CfnOutput(this, 'AlertTopicArn', { value: observability.alertTopic.topicArn })
    new cdk.CfnOutput(this, 'DashboardName', { value: 'MoveNest' })
  }
}
