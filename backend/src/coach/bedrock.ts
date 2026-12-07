export interface ToolSpec {
  name: string
  description: string
  inputSchema: Record<string, unknown>
}

export interface ConversationMessage {
  role: 'user' | 'assistant'
  content: Array<
    | { text: string }
    | { toolUse: { toolUseId: string; name: string; input: unknown } }
    | { toolResult: { toolUseId: string; content: Array<{ json: unknown }> } }
  >
}

export interface ConverseResult {
  stopReason: 'tool_use' | 'end_turn' | 'max_tokens' | string
  outputText?: string
  toolUses?: Array<{ toolUseId: string; name: string; input: unknown }>
  usage: { inputTokens: number; outputTokens: number }
}

export interface BedrockClient {
  converse(args: {
    modelId: string
    system: string
    messages: ConversationMessage[]
    tools: ToolSpec[]
    maxTokens: number
  }): Promise<ConverseResult>
}

/** Production client — dynamically imported so unit tests never load the SDK. */
export function createBedrockRuntimeClient(): BedrockClient {
  return {
    async converse(args) {
      const { BedrockRuntimeClient, ConverseCommand } = await import(
        '@aws-sdk/client-bedrock-runtime'
      )
      const client = new BedrockRuntimeClient({})
      // SDK ContentBlock unions are brittle across versions; cast at the boundary.
      const response = await client.send(
        new ConverseCommand({
          modelId: args.modelId,
          system: [{ text: args.system }],
          messages: args.messages as never,
          toolConfig: {
            tools: args.tools.map((t) => ({
              toolSpec: {
                name: t.name,
                description: t.description,
                inputSchema: { json: t.inputSchema },
              },
            })) as never,
          },
          inferenceConfig: { maxTokens: args.maxTokens },
        }),
      )

      const content = response.output?.message?.content ?? []
      const toolUses = content
        .filter((c) => c.toolUse)
        .map((c) => ({
          toolUseId: c.toolUse!.toolUseId!,
          name: c.toolUse!.name!,
          input: c.toolUse!.input,
        }))
      const outputText = content
        .filter((c) => c.text)
        .map((c) => c.text!)
        .join('\n')

      return {
        stopReason: String(response.stopReason ?? 'end_turn'),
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
