import * as iam from 'aws-cdk-lib/aws-iam'
import type * as dynamodb from 'aws-cdk-lib/aws-dynamodb'
import type * as s3 from 'aws-cdk-lib/aws-s3'
import type * as lambda from 'aws-cdk-lib/aws-lambda'

/** Least-privilege policy for the coach worker Lambda. */
export function grantCoachWorker(
  fn: lambda.Function,
  table: dynamodb.Table,
  recordings: s3.Bucket,
): void {
  fn.addToRolePolicy(
    new iam.PolicyStatement({
      sid: 'ReadFamilyDataWriteJobs',
      actions: ['dynamodb:GetItem', 'dynamodb:Query', 'dynamodb:PutItem'],
      resources: [table.tableArn],
    }),
  )
  fn.addToRolePolicy(
    new iam.PolicyStatement({
      sid: 'ReadRecordings',
      actions: ['s3:GetObject'],
      resources: [recordings.arnForObjects('families/*')],
    }),
  )
  fn.addToRolePolicy(
    new iam.PolicyStatement({
      sid: 'ListRecordingsSoMissingKeysReturn404',
      actions: ['s3:ListBucket'],
      resources: [recordings.bucketArn],
    }),
  )
}
