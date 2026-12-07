#!/usr/bin/env node
import * as cdk from 'aws-cdk-lib'
import { Aspects } from 'aws-cdk-lib'
import { AwsSolutionsChecks, NagSuppressions } from 'cdk-nag'
import { MoveNestStack } from '../lib/movenest-stack.js'

const app = new cdk.App()

const account = process.env.CDK_DEFAULT_ACCOUNT
const region = process.env.CDK_DEFAULT_REGION ?? 'ap-southeast-1'

const stack = new MoveNestStack(app, 'MoveNest', {
  env: account ? { account, region } : { region },
  description: 'MoveNest portfolio app: CloudFront + Cognito + API + Bedrock coach',
  budgetEmail: String(
    app.node.tryGetContext('budgetEmail') ??
      process.env.BUDGET_EMAIL ??
      'owner@example.com',
  ),
  githubOwner: String(app.node.tryGetContext('githubOwner') ?? 'ntttrang'),
  githubRepo: String(app.node.tryGetContext('githubRepo') ?? 'movenest'),
  modelId:
    process.env.MODEL_ID ??
    'global.anthropic.claude-haiku-4-5-20251001-v1:0',
})

Aspects.of(app).add(new AwsSolutionsChecks({ verbose: true }))

NagSuppressions.addStackSuppressions(stack, [
  {
    id: 'AwsSolutions-IAM4',
    reason: 'AWS managed basic Lambda execution role is acceptable for this portfolio demo; custom policies scope data-plane access.',
  },
  {
    id: 'AwsSolutions-IAM5',
    reason: 'Wildcard object keys are required for per-family S3 prefixes and CDK asset publishing roles.',
  },
  {
    id: 'AwsSolutions-COG1',
    reason: 'Password policy requires 8+ chars with upper, lower, digit; symbols optional for family/TV typing. Documented tradeoff.',
  },
  {
    id: 'AwsSolutions-COG2',
    reason: 'MFA is optional for a family fitness demo; Cognito still requires email+password. Documented tradeoff in PLAN.md.',
  },
  {
    id: 'AwsSolutions-COG3',
    reason: 'Advanced security (Plus tier) is out of cost scope for a portfolio demo.',
  },
  {
    id: 'AwsSolutions-COG8',
    reason: 'Cognito Plus tier / advanced security is out of portfolio cost scope; Lite/Essentials keep MAU free tier.',
  },
  {
    id: 'AwsSolutions-APIG1',
    reason: 'API access logs can be enabled later; Lambda structured logs cover demo ops.',
  },
  {
    id: 'AwsSolutions-APIG2',
    reason: 'Request validation is enforced in Lambda with zod at the boundary.',
  },
  {
    id: 'AwsSolutions-APIG4',
    reason: '/health is intentionally public for uptime checks; all data routes use Cognito JWT authorizer.',
  },
  {
    id: 'AwsSolutions-CFR1',
    reason: 'Geo restriction not required for a public portfolio demo.',
  },
  {
    id: 'AwsSolutions-CFR2',
    reason: 'WAF is optional; CloudFront flat-rate Free plan / budget alarm cover abuse for demo traffic.',
  },
  {
    id: 'AwsSolutions-CFR3',
    reason: 'Access logging can be enabled later; not required for first deploy.',
  },
  {
    id: 'AwsSolutions-CFR4',
    reason: 'Default CloudFront certificate is used (no custom domain). TLS policy is fixed by AWS for the default cert; custom cert + TLSv1.2 is a follow-up if a domain is added.',
  },
  {
    id: 'AwsSolutions-S1',
    reason: 'Server access logs omitted to keep first deploy simple; Block Public Access is on.',
  },
  {
    id: 'AwsSolutions-L1',
    reason: 'Node version pinned deliberately for Lambda; bump with runtime upgrades.',
  },
  {
    id: 'AwsSolutions-CB4',
    reason: 'CodeBuild/CDK pipeline encryption defaults are fine for this demo.',
  },
  {
    id: 'AwsSolutions-DDB3',
    reason: 'PITR omitted for destroyable demo table; enable for production data.',
  },
])

app.synth()
