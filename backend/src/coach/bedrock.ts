import {
  BedrockRuntimeClient,
  ConverseCommand,
  type ContentBlock,
  type Message,
} from '@aws-sdk/client-bedrock-runtime'

export const DEFAULT_MODEL_ID = 'global.anthropic.claude-haiku-4-5-20251001-v1:0'
export const DEFAULT_MAX_TOKENS = 2000

export interface ToolSpec {
  name: string
  description: string
  inputSchema: Record<string, unknown>
}

export interface ToolUse {
  toolUseId: string
  name: string
  input: unknown
}

export type ContentPart =
  | { text: string }
  | { toolUse: ToolUse }
  | {
      toolResult: {
        toolUseId: string
        content: Array<{ json: unknown }>
        status: 'success' | 'error'
      }
    }

export interface ConversationMessage {
  role: 'user' | 'assistant'
  content: ContentPart[]
}

export interface ConverseResult {
  stopReason: string
  outputText?: string
  toolUses?: ToolUse[]
  usage: { inputTokens: number; outputTokens: number }
}

export interface ConverseRequest {
  modelId: string
  system: string
  messages: ConversationMessage[]
  tools: ToolSpec[]
  maxTokens: number
}

/** The one Bedrock call the coach makes. Tests and evals pass a scripted fake. */
export interface BedrockClient {
  converse(request: ConverseRequest): Promise<ConverseResult>
}

export function createBedrockRuntimeClient(
  client: BedrockRuntimeClient = new BedrockRuntimeClient({}),
): BedrockClient {
  return {
    async converse(request) {
      const response = await client.send(
        new ConverseCommand({
          modelId: request.modelId,
          system: [{ text: request.system }],
          // ContentPart mirrors the SDK's ContentBlock members; tool JSON is a DocumentType.
          messages: request.messages as Message[],
          toolConfig: request.tools.length
            ? {
                tools: request.tools.map((t) => ({
                  toolSpec: {
                    name: t.name,
                    description: t.description,
                    inputSchema: { json: t.inputSchema as never },
                  },
                })),
              }
            : undefined,
          inferenceConfig: { maxTokens: request.maxTokens },
        }),
      )
      const content: ContentBlock[] = response.output?.message?.content ?? []
      const toolUses = content.flatMap((c) =>
        c.toolUse?.toolUseId && c.toolUse.name
          ? [{ toolUseId: c.toolUse.toolUseId, name: c.toolUse.name, input: c.toolUse.input }]
          : [],
      )
      const outputText = content.flatMap((c) => (c.text ? [c.text] : [])).join('\n')
      return {
        stopReason: response.stopReason ?? 'end_turn',
        outputText,
        toolUses: toolUses.length ? toolUses : undefined,
        usage: {
          inputTokens: response.usage?.inputTokens ?? 0,
          outputTokens: response.usage?.outputTokens ?? 0,
        },
      }
    },
  }
}
