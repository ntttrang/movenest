import { BedrockRuntimeClient } from '@aws-sdk/client-bedrock-runtime'
import { createBedrockRuntimeClient, DEFAULT_MAX_TOKENS, DEFAULT_MODEL_ID } from '../src/coach/bedrock.js'
import { MAX_TURNS } from '../src/coach/runCoach.js'
import { ruleBasedCoach } from './ruleBasedCoach.js'
import { BUDGET, runSuite } from './suite.js'

// Offline by default. `npm run eval:coach -- --live` calls Bedrock with your AWS credentials.
const live = process.argv.includes('--live')
const modelId = process.env.MODEL_ID ?? DEFAULT_MODEL_ID

const result = await runSuite({
  bedrock: live
    ? createBedrockRuntimeClient(new BedrockRuntimeClient({ region: process.env.AWS_REGION ?? 'ap-southeast-1' }))
    : ruleBasedCoach(),
  modelId,
  maxTokens: DEFAULT_MAX_TOKENS,
  maxTurns: MAX_TURNS,
})

console.log(`Coach eval: ${live ? `live Bedrock, ${modelId}` : 'offline rule-based model'}\n`)
for (const c of result.cases) {
  const status = c.issues.length ? 'FAIL' : 'PASS'
  console.log(
    `${status}  ${c.name.padEnd(11)} input=${c.inputTokens} output=${c.outputTokens} calls=${c.modelCalls} latency=${Math.round(c.latencyMs)}ms`,
  )
  for (const issue of c.issues) console.log(`      - ${issue}`)
}
const passed = result.cases.filter((c) => c.issues.length === 0).length
console.log(
  `\np95 latency ${Math.round(result.p95LatencyMs)}ms (budget ${BUDGET.maxP95LatencyMs}ms), input budget ${BUDGET.maxInputTokens} tokens per report`,
)
for (const issue of result.issues) console.log(`FAIL  ${issue}`)
console.log(`${passed}/${result.cases.length} fixtures passed`)

process.exitCode = passed === result.cases.length && result.issues.length === 0 ? 0 : 1
