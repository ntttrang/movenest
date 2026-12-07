# MoveNest observability

Short operator notes for the CloudWatch pieces added in PLAN P10. Log retention is **14 days** on the `api` Lambda, `coachWorker` Lambda, and HTTP API access log groups.

## Structured logs

Both Lambdas use [Powertools for AWS Lambda (TypeScript)](https://docs.powertools.aws.dev/lambda/typescript/latest/):

- JSON logs with `service` (`api` / `coachWorker`)
- `correlationId` = Lambda `awsRequestId` (and coach jobs also log `familyId` / `jobId`)

Search CloudWatch Logs Insights by `correlationId` to follow one request or job.

## Custom metrics (`MoveNest` namespace)

| Metric | Service dimension | Meaning |
| --- | --- | --- |
| `SessionsSaved` | `api` | New session items written |
| `CoachQuotaRejected` | `api` | Daily coach quota 429s |
| `CoachLatencyMs` | `coachWorker` | End-to-end job duration |
| `BedrockInputTokens` / `BedrockOutputTokens` | `coachWorker` | Converse usage |
| `CoachJobSucceeded` / `CoachJobFailed` | `coachWorker` | Job outcomes |

Emitted as Embedded Metric Format (EMF) from the handlers. Optional X-Ray tracing is **not** enabled (kept optional per PLAN).

## Dashboard

CDK creates a CloudWatch dashboard named **`MoveNest`** with widgets for:

- API Lambda errors / p95 duration
- HTTP API 4xx / 5xx
- Coach worker errors, throttles (reserved concurrency 2), p95 duration
- Coach latency and job outcomes
- Bedrock token usage
- Sessions saved / quota rejections

## Alarms → SNS email

An SNS topic (`MoveNest alerts`) is subscribed to the same email as the Budgets param (`budgetEmail`). Alarms:

- `api` Lambda errors > 0 / 5 min
- HTTP API 5xx > 5 / 5 min
- `coachWorker` Lambda errors > 0 / 5 min
- `coachWorker` throttles > 0 / 5 min
- `CoachJobFailed` > 2 / 5 min (Bedrock / loop failures)
- Coach DLQ approximate visible messages ≥ 1 (async invoke `onFailure` → SQS)

Confirm the SNS email subscription after the first deploy.

## Skeleton recordings (related)

Landmarks-only gzip JSON under `families/<familyId>/sessions/<sessionId>.json.gz`, 30-day expiry, SSE-S3, block public access. Uploads are presigned PUTs with content-type `application/json` and IAM `s3:content-length` ≤ 512 KiB. See History → **Replay** for the local/cloud skeleton animation.
