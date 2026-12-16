import { SapAnthropicBedrockInvoke } from '@sap-ai-sdk/anthropic';

import { betaTool } from '@anthropic-ai/sdk/helpers/beta/json-schema';

import type { MessageStream } from '@anthropic-ai/sdk/lib/MessageStream';
import type { BetaMessage } from '@anthropic-ai/sdk/resources/beta/messages';
import type {
  Message,
  MessageCreateParamsNonStreaming,
  MessageParam,
  Usage
} from '@anthropic-ai/sdk/resources/messages';

/**
 * Ask Claude Sonnet 4.6 about the capital of France through Bedrock Invoke.
 * @returns The Anthropic message, including content blocks and token usage.
 */
export async function createMessage(): Promise<Message> {
  const client = new SapAnthropicBedrockInvoke();

  return client.messages.create({
    model: 'anthropic--claude-4.6-sonnet',
    max_tokens: 100,
    messages: [{ role: 'user', content: 'What is the capital of France?' }]
  });
}

/**
 * Stream a Claude Sonnet 4.6 message through Bedrock Invoke.
 * @returns The native Anthropic stream with text events and final-message helpers.
 */
export function streamMessage(): MessageStream {
  const client = new SapAnthropicBedrockInvoke();

  return client.messages.stream({
    model: 'anthropic--claude-4.6-sonnet',
    max_tokens: 100,
    messages: [{ role: 'user', content: 'What is the capital of France?' }]
  });
}

const haikuModel = 'anthropic--claude-5.5-haiku';

/**
 * Ask Claude Haiku 5.5 with adaptive thinking and a medium effort level.
 * Claude Haiku 5.5 only supports adaptive thinking; `budget_tokens`, `temperature` and `top_p` are rejected.
 * @returns The Anthropic message, which may include thinking blocks.
 */
export async function createHaikuMessageWithThinking(): Promise<Message> {
  const client = new SapAnthropicBedrockInvoke();

  return client.messages.create({
    model: haikuModel,
    max_tokens: 2000,
    thinking: { type: 'adaptive' },
    output_config: { effort: 'high' },
    messages: [{ role: 'user', content: 'What is 17 multiplied by 23?' }]
  });
}

/**
 * Extract structured data from Claude Haiku 5.5 using a JSON schema output format.
 * @returns The Anthropic message, whose text block contains JSON matching the schema.
 */
export async function createHaikuStructuredMessage(): Promise<Message> {
  const client = new SapAnthropicBedrockInvoke();

  return client.messages.create({
    model: haikuModel,
    max_tokens: 200,
    output_config: {
      format: {
        type: 'json_schema',
        schema: {
          type: 'object',
          properties: {
            city: { type: 'string' },
            country: { type: 'string' }
          },
          required: ['city', 'country'],
          additionalProperties: false
        }
      }
    },
    messages: [
      { role: 'user', content: 'Where is the Eiffel Tower? Use JSON.' }
    ]
  });
}

/**
 * Let Claude Haiku 5.5 call a tool and answer with the tool result.
 * @returns The first response, containing the tool call, and the final response, containing the answer.
 */
export async function createHaikuToolUseMessages(): Promise<{
  toolUse: Message;
  answer: Message;
}> {
  const client = new SapAnthropicBedrockInvoke();
  const tools = [
    {
      name: 'get_weather',
      description: 'Get the current weather for a city.',
      strict: true,
      input_schema: {
        type: 'object' as const,
        properties: { city: { type: 'string' } },
        required: ['city'],
        additionalProperties: false
      }
    }
  ];
  const messages: MessageParam[] = [
    { role: 'user', content: 'What is the weather in Berlin?' }
  ];

  const toolUse = await client.messages.create({
    model: haikuModel,
    max_tokens: 300,
    tools,
    messages
  });
  const toolUseBlock = toolUse.content.find(block => block.type === 'tool_use');
  if (!toolUseBlock) {
    throw new Error('Expected Claude to call the get_weather tool.');
  }

  const answer = await client.messages.create({
    model: haikuModel,
    max_tokens: 300,
    tools,
    messages: [
      ...messages,
      { role: 'assistant', content: toolUse.content },
      {
        role: 'user',
        content: [
          {
            type: 'tool_result',
            tool_use_id: toolUseBlock.id,
            content: '12°C and cloudy'
          }
        ]
      }
    ]
  });

  return { toolUse, answer };
}

/**
 * Let the Anthropic tool runner execute a local tool for Claude Haiku 5.5.
 * @returns The final Anthropic message after all tool calls are resolved.
 */
export async function runHaikuToolRunner(): Promise<BetaMessage> {
  const client = new SapAnthropicBedrockInvoke();
  const weatherTool = betaTool({
    name: 'get_weather',
    description: 'Get the current weather for a city.',
    inputSchema: {
      type: 'object',
      properties: { city: { type: 'string' } },
      required: ['city']
    },
    run: ({ city }) => `Sunny and 25°C in ${city}`
  });

  return client.beta.messages.toolRunner({
    model: haikuModel,
    max_tokens: 400,
    tools: [weatherTool],
    messages: [{ role: 'user', content: 'What is the weather in Lisbon?' }]
  });
}

/**
 * Send the same long prompt twice with top-level automatic prompt caching enabled.
 * The first request writes the cache and the second request reads from it.
 * @returns The usage of both requests.
 */
export async function createHaikuCachedMessages(): Promise<{
  first: Usage;
  second: Usage;
}> {
  const client = new SapAnthropicBedrockInvoke();
  // Repeated filler text to exceed the minimum cacheable token threshold.
  const filler = Array.from(
    { length: 700 },
    (_, i) => `Fact ${i}: the quick brown fox number ${i} jumps over dog ${i}.`
  ).join('\n');
  const request = {
    model: haikuModel,
    max_tokens: 20,
    cache_control: { type: 'ephemeral' },
    messages: [
      {
        role: 'user',
        content: `${filler}\nCache run ${crypto.randomUUID()}. Say OK.`
      }
    ]
  } satisfies MessageCreateParamsNonStreaming;

  const first = await client.messages.create(request);
  const second = await client.messages.create(request);
  return { first: first.usage, second: second.usage };
}
