import {
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  QueryCommand,
  UpdateCommand,
} from '@aws-sdk/lib-dynamodb'
import { DynamoDBClient } from '@aws-sdk/client-dynamodb'
import type { DocumentStore, RepoItem } from './repository.js'

export function createDynamoDocumentStore(tableName: string): DocumentStore {
  const client = DynamoDBDocumentClient.from(new DynamoDBClient({}), {
    marshallOptions: { removeUndefinedValues: true },
  })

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
            ConditionExpression: condition,
          }),
        )
        return 'ok'
      } catch (err) {
        if (
          err &&
          typeof err === 'object' &&
          'name' in err &&
          err.name === 'ConditionalCheckFailedException'
        ) {
          return 'exists'
        }
        throw err
      }
    },

    async queryPrefix(pk, skPrefix) {
      const res = await client.send(
        new QueryCommand({
          TableName: tableName,
          KeyConditionExpression: 'PK = :pk AND begins_with(SK, :sk)',
          ExpressionAttributeValues: { ':pk': pk, ':sk': skPrefix },
          ScanIndexForward: false,
        }),
      )
      return (res.Items as RepoItem[] | undefined) ?? []
    },

    async update(item) {
      await client.send(
        new PutCommand({
          TableName: tableName,
          Item: item,
        }),
      )
    },

    async addQuota(pk, sk, max, ttlEpochSec) {
      try {
        await client.send(
          new UpdateCommand({
            TableName: tableName,
            Key: { PK: pk, SK: sk },
            UpdateExpression:
              'SET #entity = if_not_exists(#entity, :entity), #ttl = :ttl ADD #count :one',
            ConditionExpression:
              'attribute_not_exists(#count) OR #count < :max',
            ExpressionAttributeNames: {
              '#count': 'count',
              '#entity': 'entity',
              '#ttl': 'ttl',
            },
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
        if (
          err &&
          typeof err === 'object' &&
          'name' in err &&
          err.name === 'ConditionalCheckFailedException'
        ) {
          return false
        }
        throw err
      }
    },
  }
}
