import { App } from 'aws-cdk-lib'
import { Match, Template } from 'aws-cdk-lib/assertions'
import { beforeAll, describe, expect, it } from 'vitest'
import { FAMILY_ROUTES, PUBLIC_ROUTES } from '../src/api/routes.js'
import { DEFAULT_MODEL_ID } from '../src/coach/bedrock.js'
import { STALE_PENDING_MS } from '../src/lib/jobs.js'
import { defineApp } from './app.js'
import { foundationModelId } from './movenest-stack.js'

type Resource = { Properties: Record<string, any> }
type Statement = { Sid?: string; Action: string | string[]; Resource: unknown }

let template: Template

function resources(type: string): Resource[] {
  return Object.values(template.findResources(type)) as Resource[]
}

function policyStatements(sid: string): Statement[] {
  return resources('AWS::IAM::Policy')
    .flatMap((policy) => policy.Properties.PolicyDocument.Statement as Statement[])
    .filter((statement) => statement.Sid === sid)
}

function lambdaByEnv(key: string): Resource {
  const [fn] = resources('AWS::Lambda::Function').filter(
    (candidate) => candidate.Properties.Environment?.Variables?.[key] !== undefined,
  )
  if (!fn) throw new Error(`no Lambda with ${key}`)
  return fn
}

describe('MoveNestStack', () => {
  beforeAll(() => {
    const app = new App({ context: { 'aws:cdk:bundling-stacks': [] } })
    const stack = defineApp(app)
    // Throws "Validation failed" on any cdk-nag finding that is not acknowledged.
    app.synth()
    template = Template.fromStack(stack)
  })

  it('synthesizes with cdk-nag AwsSolutions checks and no unacknowledged findings', () => {
    expect(template).toBeDefined()
  })

  it('blocks public access on both buckets and expires recordings after 30 days', () => {
    const buckets = resources('AWS::S3::Bucket')
    expect(buckets).toHaveLength(2)
    for (const bucket of buckets) {
      expect(bucket.Properties.PublicAccessBlockConfiguration).toEqual({
        BlockPublicAcls: true,
        BlockPublicPolicy: true,
        IgnorePublicAcls: true,
        RestrictPublicBuckets: true,
      })
    }
    template.hasResourceProperties('AWS::S3::Bucket', {
      LifecycleConfiguration: { Rules: [Match.objectLike({ ExpirationInDays: 30, Status: 'Enabled' })] },
    })
  })

  it('serves the web bucket only through CloudFront Origin Access Control', () => {
    template.resourceCountIs('AWS::CloudFront::OriginAccessControl', 1)
    template.hasResourceProperties('AWS::CloudFront::Distribution', {
      DistributionConfig: Match.objectLike({
        Origins: [Match.objectLike({ OriginAccessControlId: Match.anyValue() })],
        DefaultCacheBehavior: Match.objectLike({ ViewerProtocolPolicy: 'redirect-to-https' }),
      }),
    })
  })

  it('lets the GitHub deploy role do nothing but assume CDK bootstrap roles, from main only', () => {
    const [role] = Object.entries(
      template.findResources('AWS::IAM::Role', { Properties: { RoleName: 'movenest-gha-deploy' } }),
    )
    expect(role).toBeDefined()
    const [logicalId, { Properties: props }] = role!
    expect(props.ManagedPolicyArns).toBeUndefined()

    const statements = (props.Policies as { PolicyDocument: { Statement: Statement[] } }[]).flatMap(
      (policy) => policy.PolicyDocument.Statement,
    )
    expect(statements).toHaveLength(1)
    expect(statements[0]!.Action).toEqual(['sts:AssumeRole', 'sts:TagSession'])
    expect(JSON.stringify(statements[0]!.Resource)).toMatch(/:role\/cdk-hnb659fds-\*"/)

    const attached = resources('AWS::IAM::Policy').filter((policy) =>
      JSON.stringify(policy.Properties.Roles).includes(`"${logicalId}"`),
    )
    expect(attached).toEqual([])

    expect(props.AssumeRolePolicyDocument.Statement[0].Condition).toEqual({
      StringEquals: {
        'token.actions.githubusercontent.com:aud': 'sts.amazonaws.com',
        'token.actions.githubusercontent.com:sub': 'repo:ntttrang/movenest:ref:refs/heads/main',
      },
    })
  })

  it('caps spend with a $10 monthly budget', () => {
    template.hasResourceProperties('AWS::Budgets::Budget', {
      Budget: Match.objectLike({ BudgetLimit: { Amount: 10, Unit: 'USD' }, TimeUnit: 'MONTHLY' }),
    })
  })

  it('runs the coach worker at concurrency 2 and lets lost jobs time out as failed', () => {
    const worker = lambdaByEnv('MODEL_ID')
    expect(worker.Properties.ReservedConcurrentExecutions).toBe(2)
    expect(worker.Properties.Environment.Variables.MODEL_ID).toBe(DEFAULT_MODEL_ID)

    const [invokeConfig] = resources('AWS::Lambda::EventInvokeConfig')
    expect(invokeConfig!.Properties.MaximumRetryAttempts).toBe(0)
    const lifetimeMs =
      (worker.Properties.Timeout + invokeConfig!.Properties.MaximumEventAgeInSeconds) * 1000
    expect(lifetimeMs).toBeLessThan(STALE_PENDING_MS)
  })

  it('grants Bedrock InvokeModel on the pinned model only', () => {
    const [statement] = policyStatements('InvokeCoachModel')
    expect(statement!.Action).toBe('bedrock:InvokeModel')
    const pinned = [
      `inference-profile/${DEFAULT_MODEL_ID}"`,
      `foundation-model/${foundationModelId(DEFAULT_MODEL_ID)}"`,
    ]
    const arns = (statement!.Resource as unknown[]).map((arn) => JSON.stringify(arn))
    expect(arns).toHaveLength(3)
    for (const arn of arns) expect(pinned.some((suffix) => arn.includes(suffix))).toBe(true)
  })

  it('gives the Lambdas item-level table actions only, and the worker no update or delete', () => {
    const tableActions = (sid: string) => [policyStatements(sid)[0]!.Action].flat().sort()
    expect(tableActions('FamilyTableReadWrite')).toEqual([
      'dynamodb:GetItem',
      'dynamodb:PutItem',
      'dynamodb:Query',
      'dynamodb:UpdateItem',
    ])
    expect(tableActions('ReadFamilyDataWriteJobs')).toEqual(['dynamodb:GetItem', 'dynamodb:PutItem', 'dynamodb:Query'])
  })

  it('routes every family endpoint through the Cognito JWT authorizer', () => {
    const routes = resources('AWS::ApiGatewayV2::Route').map((route) => route.Properties)
    const keys = routes.map((route) => route.RouteKey as string).sort()
    expect(keys).toEqual([...FAMILY_ROUTES, ...PUBLIC_ROUTES].sort())
    for (const route of routes) {
      const isPublic = (PUBLIC_ROUTES as readonly string[]).includes(route.RouteKey)
      if (isPublic) expect(route.AuthorizationType).not.toBe('JWT')
      else expect(route.AuthorizationType).toBe('JWT')
    }
    template.hasResourceProperties('AWS::ApiGatewayV2::Stage', {
      StageName: '$default',
      DefaultRouteSettings: Match.objectLike({ ThrottlingRateLimit: 20, ThrottlingBurstLimit: 40 }),
    })
  })

  it('exports what the web app and CI read', () => {
    const outputs = Object.keys(template.toJSON().Outputs)
    expect(outputs).toEqual(
      expect.arrayContaining(['CloudFrontURL', 'ApiUrl', 'UserPoolId', 'UserPoolClientId', 'TableName', 'Region']),
    )
    expect(template.toJSON().Outputs.Region.Value).toBe('ap-southeast-1')
  })
})
