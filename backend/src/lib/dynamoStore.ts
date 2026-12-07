import { DynamoDBClient } from '@aws-sdk/client-dynamodb'
import {
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  QueryCommand,
  UpdateCommand,
} from '@aws-sdk/lib-dynamodb'
import type { DocumentStore, RepoItem } from './repository.js'

function isConditionFailure(err: unknown): boolean {
  return err instanceof Error && err.name === 'ConditionalCheckFailedException'
}

export function createDynamoDocumentStore(
  tableName: string,
  client: Pick<DynamoDBDocumentClient, 'send'> = DynamoDBDocumentClient.from(
    new DynamoDBClient({}),
    { marshallOptions: { removeUndefinedValues: true } },
  ),
): DocumentStore {
  return {
    async get(pk, sk) {
      const res = await client.send(
        new GetCommand({ TableName: tableName, Key: { PK: pk, SK: sk } }),
      )
      return (res.Item as RepoItem | undefined) ?? null
    },

    async put(item, condition) {
      try {
        await client.send(
          new PutCommand({
            TableName: tableName,
            Item: item,
            ConditionExpression:
              condition === 'absent' ? 'attribute_not_exists(SK)' : undefined,
          }),
        )
        return 'ok'
      } catch (err) {
        if (isConditionFailure(err)) return 'exists'
        throw err
      }
    },

    async query(pk, range, limit) {
      const keyCondition =
        'prefix' in range
          ? { expr: 'begins_with(SK, :a)', values: { ':a': range.prefix } }
          : { expr: 'SK BETWEEN :a AND :b', values: { ':a': range.from, ':b': range.to } }
      const items: RepoItem[] = []
      let startKey: Record<string, unknown> | undefined
      do {
        const res = await client.send(
          new QueryCommand({
            TableName: tableName,
            KeyConditionExpression: `PK = :pk AND ${keyCondition.expr}`,
            ExpressionAttributeValues: { ':pk': pk, ...keyCondition.values },
            ScanIndexForward: false,
            Limit: limit === undefined ? undefined : limit - items.length,
            ExclusiveStartKey: startKey,
          }),
        )
        items.push(...((res.Items as RepoItem[] | undefined) ?? []))
        startKey = res.LastEvaluatedKey
      } while (startKey && (limit === undefined || items.length < limit))
      return items
    },

    async addQuota(pk, sk, max, ttlEpochSec) {
      try {
        await client.send(
          new UpdateCommand({
            TableName: tableName,
            Key: { PK: pk, SK: sk },
            UpdateExpression: 'SET #entity = :entity, #ttl = :ttl ADD #count :one',
            ConditionExpression: 'attribute_not_exists(#count) OR #count < :max',
            ExpressionAttributeNames: { '#count': 'count', '#entity': 'entity', '#ttl': 'ttl' },
            ExpressionAttributeValues: {
              ':one': 1,
              ':max': max,
              ':entity': 'quota',
              ':ttl': ttlEpochSec,
            },
          }),
        )
        return true
      } catch (err) {
        if (isConditionFailure(err)) return false
        throw err
      }
    },
  }
}
