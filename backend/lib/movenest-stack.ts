import * as cdk from 'aws-cdk-lib'
import * as budgets from 'aws-cdk-lib/aws-budgets'
import * as cloudfront from 'aws-cdk-lib/aws-cloudfront'
import * as origins from 'aws-cdk-lib/aws-cloudfront-origins'
import * as cognito from 'aws-cdk-lib/aws-cognito'
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb'
import * as iam from 'aws-cdk-lib/aws-iam'
import * as lambda from 'aws-cdk-lib/aws-lambda'
import { NodejsFunction } from 'aws-cdk-lib/aws-lambda-nodejs'
import * as apigwv2 from 'aws-cdk-lib/aws-apigatewayv2'
import * as apigwIntegrations from 'aws-cdk-lib/aws-apigatewayv2-integrations'
import * as apigwAuthorizers from 'aws-cdk-lib/aws-apigatewayv2-authorizers'
import * as s3 from 'aws-cdk-lib/aws-s3'
import * as s3deploy from 'aws-cdk-lib/aws-s3-deployment'
import * as ssm from 'aws-cdk-lib/aws-ssm'
import { Construct } from 'constructs'
import * as path from 'node:path'
import { fileURLToPath } from 'node:url'
import * as fs from 'node:fs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

export interface MoveNestStackProps extends cdk.StackProps {
  budgetEmail: string
  githubOwner: string
  githubRepo: string
  modelId: string
}

export class MoveNestStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props: MoveNestStackProps) {
    super(scope, id, props)

    // --- Cost guardrail ---
    new budgets.CfnBudget(this, 'MonthlyBudget', {
      budget: {
        budgetType: 'COST',
        timeUnit: 'MONTHLY',
        budgetLimit: { amount: 10, unit: 'USD' },
        budgetName: 'MoveNest-Monthly',
      },
      notificationsWithSubscribers: [
        {
          notification: {
            notificationType: 'ACTUAL',
            comparisonOperator: 'GREATER_THAN',
            threshold: 50,
            thresholdType: 'PERCENTAGE',
          },
          subscribers: [{ subscriptionType: 'EMAIL', address: props.budgetEmail }],
        },
        {
          notification: {
            notificationType: 'ACTUAL',
            comparisonOperator: 'GREATER_THAN',
            threshold: 80,
            thresholdType: 'PERCENTAGE',
          },
          subscribers: [{ subscriptionType: 'EMAIL', address: props.budgetEmail }],
        },
        {
          notification: {
            notificationType: 'FORECASTED',
            comparisonOperator: 'GREATER_THAN',
            threshold: 100,
            thresholdType: 'PERCENTAGE',
          },
          subscribers: [{ subscriptionType: 'EMAIL', address: props.budgetEmail }],
        },
      ],
    })

    // --- GitHub OIDC deploy role (assumes CDK bootstrap roles only) ---
    const githubProvider = new iam.OpenIdConnectProvider(this, 'GitHubOidc', {
      url: 'https://token.actions.githubusercontent.com',
      clientIds: ['sts.amazonaws.com'],
    })

    const deployRole = new iam.Role(this, 'GitHubDeployRole', {
      roleName: 'movenest-gha-deploy',
      assumedBy: new iam.WebIdentityPrincipal(
        githubProvider.openIdConnectProviderArn,
        {
          StringEquals: {
            'token.actions.githubusercontent.com:aud': 'sts.amazonaws.com',
          },
          StringLike: {
            'token.actions.githubusercontent.com:sub': `repo:${props.githubOwner}/${props.githubRepo}:ref:refs/heads/main`,
          },
        },
      ),
      description: 'GitHub Actions deploy role for MoveNest (OIDC)',
    })
    deployRole.addToPolicy(
      new iam.PolicyStatement({
        sid: 'AssumeCdkBootstrapRoles',
        actions: ['sts:AssumeRole', 'sts:TagSession'],
        resources: [`arn:aws:iam::${this.account}:role/cdk-hnb659fds-*`],
      }),
    )

    // --- Web hosting ---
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
        cachedMethods: cloudfront.CachedMethods.CACHE_GET_HEAD_OPTIONS,
      },
      defaultRootObject: 'index.html',
      // Default CloudFront cert cannot raise MinimumProtocolVersion; custom domain later.
    })

    // --- Auth ---
    const userPool = new cognito.UserPool(this, 'FamilyPool', {
      selfSignUpEnabled: true,
      signInAliases: { email: true },
      autoVerify: { email: true },
      passwordPolicy: {
        minLength: 8,
        requireLowercase: true,
        requireUppercase: true,
        requireDigits: true,
        requireSymbols: false,
      },
      accountRecovery: cognito.AccountRecovery.EMAIL_ONLY,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
    })
    const userPoolClient = userPool.addClient('WebClient', {
      authFlows: { userPassword: true, userSrp: true },
      generateSecret: false,
    })

    // --- Data ---
    const table = new dynamodb.Table(this, 'MoveNestTable', {
      partitionKey: { name: 'PK', type: dynamodb.AttributeType.STRING },
      sortKey: { name: 'SK', type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
      pointInTimeRecoverySpecification: { pointInTimeRecoveryEnabled: false },
    })

    const recordings = new s3.Bucket(this, 'RecordingsBucket', {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      encryption: s3.BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      lifecycleRules: [{ expiration: cdk.Duration.days(30) }],
      removalPolicy: cdk.RemovalPolicy.DESTROY,
      autoDeleteObjects: true,
    })

    // --- Demo family secret placeholder (password set by operator) ---
    new ssm.StringParameter(this, 'DemoFamilyParam', {
      parameterName: '/movenest/demo-family',
      stringValue: JSON.stringify({
        email: 'demo@movenest.app',
        password: 'REPLACE_AFTER_DEPLOY',
      }),
      description:
        'Demo family login for recruiters. Replace password via CLI; never commit real secrets.',
      tier: ssm.ParameterTier.STANDARD,
    })

    // --- Lambdas ---
    const coachWorker = new NodejsFunction(this, 'CoachWorker', {
      entry: path.join(__dirname, '../src/coach/handler.ts'),
      handler: 'handler',
      runtime: lambda.Runtime.NODEJS_22_X,
      timeout: cdk.Duration.seconds(60),
      memorySize: 512,
      reservedConcurrentExecutions: 2,
      environment: {
        TABLE_NAME: table.tableName,
        MODEL_ID: props.modelId,
        RECORDINGS_BUCKET: recordings.bucketName,
        DAILY_COACH_QUOTA: '5',
      },
      bundling: {
        minify: true,
        sourceMap: true,
        target: 'node22',
      },
    })
    table.grantReadWriteData(coachWorker)
    recordings.grantRead(coachWorker)
    coachWorker.addToRolePolicy(
      new iam.PolicyStatement({
        actions: ['bedrock:InvokeModel'],
        resources: [
          `arn:aws:bedrock:*::foundation-model/*`,
          `arn:aws:bedrock:${this.region}:${this.account}:inference-profile/*`,
          `arn:aws:bedrock:*:${this.account}:inference-profile/*`,
        ],
      }),
    )

    const apiFn = new NodejsFunction(this, 'ApiFunction', {
      entry: path.join(__dirname, '../src/api/handler.ts'),
      handler: 'handler',
      runtime: lambda.Runtime.NODEJS_22_X,
      timeout: cdk.Duration.seconds(15),
      memorySize: 256,
      environment: {
        TABLE_NAME: table.tableName,
        COACH_FUNCTION_NAME: coachWorker.functionName,
        RECORDINGS_BUCKET: recordings.bucketName,
        DAILY_COACH_QUOTA: '5',
        MODEL_ID: props.modelId,
      },
      bundling: {
        minify: true,
        sourceMap: true,
        target: 'node22',
      },
    })
    table.grantReadWriteData(apiFn)
    recordings.grantPut(apiFn)
    coachWorker.grantInvoke(apiFn)

    const httpApi = new apigwv2.HttpApi(this, 'HttpApi', {
      apiName: 'movenest-api',
      corsPreflight: {
        allowHeaders: ['authorization', 'content-type'],
        allowMethods: [
          apigwv2.CorsHttpMethod.GET,
          apigwv2.CorsHttpMethod.POST,
          apigwv2.CorsHttpMethod.OPTIONS,
        ],
        allowOrigins: ['*'],
        maxAge: cdk.Duration.days(1),
      },
    })

    const authorizer = new apigwAuthorizers.HttpJwtAuthorizer(
      'CognitoAuthorizer',
      `https://cognito-idp.${this.region}.amazonaws.com/${userPool.userPoolId}`,
      { jwtAudience: [userPoolClient.userPoolClientId] },
    )

    const integration = new apigwIntegrations.HttpLambdaIntegration(
      'ApiIntegration',
      apiFn,
    )

    const authRoutes: Array<{ path: string; methods: apigwv2.HttpMethod[] }> = [
      { path: '/players', methods: [apigwv2.HttpMethod.GET, apigwv2.HttpMethod.POST] },
      { path: '/sessions', methods: [apigwv2.HttpMethod.GET, apigwv2.HttpMethod.POST] },
      { path: '/sessions/{id}/recording-url', methods: [apigwv2.HttpMethod.POST] },
      { path: '/leaderboard', methods: [apigwv2.HttpMethod.GET] },
      { path: '/coach/reports', methods: [apigwv2.HttpMethod.POST] },
      { path: '/coach/reports/{jobId}', methods: [apigwv2.HttpMethod.GET] },
      { path: '/coach/plan-lab', methods: [apigwv2.HttpMethod.POST] },
      { path: '/coach/plan-lab/{jobId}', methods: [apigwv2.HttpMethod.GET] },
    ]

    for (const route of authRoutes) {
      httpApi.addRoutes({
        path: route.path,
        methods: route.methods,
        integration,
        authorizer,
      })
    }

    // Default stage throttling (per-route throttle is not on AddRoutesOptions in this CDK version).
    const stage = httpApi.defaultStage?.node.defaultChild as apigwv2.CfnStage | undefined
    stage?.addPropertyOverride('DefaultRouteSettings.ThrottlingBurstLimit', 40)
    stage?.addPropertyOverride('DefaultRouteSettings.ThrottlingRateLimit', 20)

    httpApi.addRoutes({
      path: '/health',
      methods: [apigwv2.HttpMethod.GET],
      integration,
    })

    // --- Deploy web assets if dist exists; always write config.json ---
    const webDist = path.join(__dirname, '../../web/dist')
    const configSource = s3deploy.Source.jsonData('config.json', {
      apiBaseUrl: httpApi.apiEndpoint,
      region: this.region,
      userPoolId: userPool.userPoolId,
      userPoolClientId: userPoolClient.userPoolClientId,
      demoFamilyHint:
        'Demo login email is demo@movenest.app. Password is in SSM /movenest/demo-family (see docs/SETUP-AWS.md).',
    })

    const sources = [configSource]
    if (fs.existsSync(webDist)) {
      sources.unshift(s3deploy.Source.asset(webDist))
    }

    new s3deploy.BucketDeployment(this, 'DeployWeb', {
      sources,
      destinationBucket: webBucket,
      distribution,
      distributionPaths: ['/*'],
    })

    new cdk.CfnOutput(this, 'CloudFrontURL', {
      value: `https://${distribution.distributionDomainName}`,
    })
    new cdk.CfnOutput(this, 'ApiUrl', { value: httpApi.apiEndpoint })
    new cdk.CfnOutput(this, 'UserPoolId', { value: userPool.userPoolId })
    new cdk.CfnOutput(this, 'UserPoolClientId', {
      value: userPoolClient.userPoolClientId,
    })
    new cdk.CfnOutput(this, 'TableName', { value: table.tableName })
    new cdk.CfnOutput(this, 'DeployRoleArn', { value: deployRole.roleArn })
    new cdk.CfnOutput(this, 'Region', { value: this.region })
    new cdk.CfnOutput(this, 'ModelId', { value: props.modelId })
  }
}
