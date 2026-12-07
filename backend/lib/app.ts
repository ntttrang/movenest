import { Validations, type App } from 'aws-cdk-lib'
import { AwsSolutionsChecks } from 'cdk-nag'
import { DEFAULT_MODEL_ID } from '../src/coach/bedrock.js'
import { MoveNestStack } from './movenest-stack.js'

/** Defines every MoveNest stack plus cdk-nag; synthesis fails on any unacknowledged finding. */
export function defineApp(app: App): MoveNestStack {
  const context = (key: string): string | undefined => app.node.tryGetContext(key) ?? undefined

  const stack = new MoveNestStack(app, 'MoveNest', {
    env: { account: process.env.CDK_DEFAULT_ACCOUNT, region: 'ap-southeast-1' },
    description: 'MoveNest: CloudFront + Cognito + HTTP API + DynamoDB + Bedrock coach',
    budgetEmail: context('budgetEmail') ?? process.env.BUDGET_EMAIL ?? 'owner@example.com',
    githubOwner: context('githubOwner') ?? 'ntttrang',
    githubRepo: context('githubRepo') ?? 'movenest',
    githubOidcProviderArn: context('githubOidcProviderArn'),
    modelId: context('modelId') ?? process.env.MODEL_ID ?? DEFAULT_MODEL_ID,
  })

  Validations.of(app).addPlugins(new AwsSolutionsChecks(app, { verbose: true }))
  return stack
}
