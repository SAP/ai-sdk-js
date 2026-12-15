import { randomUUID } from 'node:crypto';

import { createLogger } from '@sap-cloud-sdk/util';

import { AIMessage, AIMessageChunk } from '@langchain/core/messages';
import { toJsonSchema } from '@langchain/core/utils/json_schema';
import { isInteropZodSchema } from '@langchain/core/utils/types';

import { isMessageOfType } from '../message.ts';

import type {
  OrchestrationStreamChunkResponse,
  PromptTemplate
} from '@sap-ai-sdk/orchestration';
import type {
  AssistantChatMessage,
  CacheControl,
  ChatCompletionTool,
  ChatMessage,
  ChatMessageContent,
  CompletionPostResponse,
  FunctionObject,
  MessageToolCalls,
  ReasoningBlock,
  SystemChatMessage,
  TokenUsage,
  ToolChatMessage,
  UserChatMessage,
  TemplateRef,
  ToolCallChunk as OrchestrationToolCallChunk
} from '@sap-ai-sdk/orchestration/internal.js';
import type { Xor } from '@sap-cloud-sdk/util';

import type { ChatOrchestrationToolType } from './types.ts';
import type { ToolDefinition } from '@langchain/core/language_models/base';
import type {
  BaseMessage,
  ContentBlock,
  HumanMessage,
  SystemMessage,
  ToolMessage
} from '@langchain/core/messages';
import type { ToolCall, ToolCallChunk } from '@langchain/core/messages/tool';
import type { ChatResult } from '@langchain/core/outputs';

const logger = createLogger({
  package: 'langchain',
  messageContext: 'orchestration-util'
});

/**
 * Maps a {@link ChatOrchestrationToolType} to {@link FunctionObject}.
 * @param tool - Base class for tools that accept input of any shape defined by a Zod schema.
 * @param strict - Whether to enforce strict mode for the function call.
 * @returns The Orchestration chat completion function.
 * @internal
 */
export function mapToolToOrchestrationFunction(
  tool: ChatOrchestrationToolType,
  strict?: boolean
): FunctionObject {
  if (isToolDefinitionLike(tool)) {
    return {
      name: tool.function.name,
      description: tool.function.description,
      parameters: tool.function.parameters ?? {
        type: 'object',
        properties: {}
      },
      ...// If strict defined in kwargs
      ((strict !== undefined && { strict }) ||
        // If strict defined in Orchestration tool function, e.g., set previously when calling `bindTools()`.
        // Notice that LangChain ToolDefinition does not have strict property.
        ('strict' in tool.function &&
          tool.function.strict !== undefined && {
            strict: tool.function.strict
          }))
    };
  }
  // StructuredTool like object
  return {
    name: tool.name,
    description: tool.description,
    parameters: isInteropZodSchema(tool.schema)
      ? toJsonSchema(tool.schema)
      : tool.schema,
    ...(strict !== undefined && { strict })
  };
}

/**
 * Maps a LangChain {@link ChatOrchestrationToolType} to {@link ChatCompletionTool}.
 * @param tool - Base class for tools that accept input of any shape defined by a Zod schema.
 * @param strict - Whether to enforce strict mode for the function call.
 * @returns The Orchestration chat completion tool.
 * @internal
 */
export function mapToolToChatCompletionTool(
  tool: ChatOrchestrationToolType,
  strict?: boolean
): ChatCompletionTool {
  return {
    type: 'function',
    function: mapToolToOrchestrationFunction(tool, strict)
  };
}

/**
 * Checks if the object is a {@link TemplateRef}.
 * @param object - The object to check.
 * @returns True if the object is a {@link TemplateRef}.
 * @internal
 */
export function isTemplateRef(
  object: Xor<PromptTemplate, TemplateRef>
): object is TemplateRef {
  return object && typeof object === 'object' && 'template_ref' in object;
}

/**
 * Maps {@link BaseMessage} to {@link ChatMessage}.
 * @param message - The message to map.
 * @returns The {@link ChatMessage}.
 */
// TODO: Add mapping of refusal property, once LangChain base class supports it natively.
function mapBaseMessageToChatMessage(message: BaseMessage): ChatMessage {
  if (isMessageOfType(message, 'ai')) {
    return mapAiMessageToOrchestrationAssistantMessage(message);
  }
  if (isMessageOfType(message, 'human')) {
    return mapHumanMessageToChatMessage(message);
  }
  if (isMessageOfType(message, 'system')) {
    return mapSystemMessageToOrchestrationSystemMessage(message);
  }
  if (isMessageOfType(message, 'tool')) {
    return mapToolMessageToOrchestrationToolMessage(message);
  }
  throw new Error(`Unsupported message type: ${message.type}`);
}

/**
 * Maps LangChain's {@link ToolCall} to Orchestration's {@link MessageToolCalls}.
 * @param toolCalls - The {@link ToolCall} to map.
 * @returns The Orchestration {@link MessageToolCalls}.
 */
function mapLangChainToolCallToOrchestrationToolCall(
  toolCalls?: ToolCall[]
): MessageToolCalls | undefined {
  return toolCalls?.map(toolCall => ({
    id: toolCall.id || randomUUID(),
    type: 'function',
    function: {
      name: toolCall.name,
      arguments: JSON.stringify(toolCall.args)
    }
  }));
}

/**
 * Maps LangChain's {@link AIMessage} to Orchestration's {@link AssistantChatMessage}.
 * @param message - The {@link AIMessage} to map.
 * @returns The Orchestration {@link AssistantChatMessage}.
 */
function mapAiMessageToOrchestrationAssistantMessage(
  message: AIMessage
): AssistantChatMessage {
  const tool_calls =
    mapLangChainToolCallToOrchestrationToolCall(message.tool_calls) ??
    message.additional_kwargs.tool_calls;
  const reasoning_content = extractReasoningBlocks(message);
  const content = cloneMessageContent(
    stripReasoningFromContent(message.content)
  );
  // Reasoning is forwarded to the service only from `additional_kwargs.reasoning_content`.
  // Reasoning blocks placed directly in `content` are treated as output-only (matching the
  // OpenAI Chat Completions convention) and are stripped from the request.
  if (!reasoning_content?.length && contentHasReasoning(message.content)) {
    logger.warn(
      'Reasoning blocks found in message content but not in `additional_kwargs.reasoning_content`. ' +
        'Reasoning is not forwarded to the orchestration service from content; provide it via ' +
        '`additional_kwargs.reasoning_content` to round-trip reasoning (including signatures).'
    );
  }
  return {
    ...(tool_calls?.length ? { tool_calls } : {}),
    ...(reasoning_content?.length ? { reasoning_content } : {}),
    content,
    role: 'assistant'
  } as AssistantChatMessage;
}

function extractReasoningBlocks(
  message: AIMessage
): ReasoningBlock[] | undefined {
  const rawBlocks = message.additional_kwargs.reasoning_content;
  if (Array.isArray(rawBlocks) && rawBlocks.length) {
    // Stream indices are only for LangChain's concat(), not service input.
    return (rawBlocks as (ReasoningBlock & { index?: number })[]).map(
      ({ index: _index, ...block }) => block
    );
  }
  return undefined;
}

function contentHasReasoning(content: AIMessage['content']): boolean {
  return (
    Array.isArray(content) &&
    content.some(
      b => b && typeof b === 'object' && 'type' in b && b.type === 'reasoning'
    )
  );
}

function stripReasoningFromContent(
  content: AIMessage['content']
): AIMessage['content'] {
  if (!Array.isArray(content)) {
    return content;
  }
  const stripped = (
    content as (ContentBlock.Reasoning | ContentBlock.Text)[]
  ).filter(b => b.type !== 'reasoning');
  if (!stripped.length) {
    return '';
  }
  if (stripped.length === 1 && stripped[0].type === 'text') {
    return stripped[0].text;
  }
  return stripped;
}

function cloneMessageContent<TContent>(content: TContent): TContent {
  if (!Array.isArray(content)) {
    return content;
  }

  // Shallow-clone blocks so cache_control mutations never touch caller-owned messages.
  return content.map(block =>
    block && typeof block === 'object' ? { ...block } : block
  ) as TContent;
}

function mapHumanMessageToChatMessage(message: HumanMessage): UserChatMessage {
  const content = Array.isArray(message.content)
    ? message.content.map(item => ({
        ...item,
        ...(item.type === 'image_url' && typeof item.image_url === 'string'
          ? {
              image_url: {
                url: item.image_url
              }
            }
          : {})
      }))
    : message.content;

  return {
    role: 'user',
    content
  } as UserChatMessage;
}

function mapSystemMessageToOrchestrationSystemMessage(
  message: SystemMessage
): SystemChatMessage {
  if (
    typeof message.content !== 'string' &&
    message.content.some(content => content.type !== 'text')
  ) {
    throw new Error(
      'The content type of system message can only be "text" in the Orchestration Client.'
    );
  }
  return {
    role: 'system',
    content: cloneMessageContent(message.content) as ChatMessageContent
  };
}

function mapToolMessageToOrchestrationToolMessage(
  message: ToolMessage
): ToolChatMessage {
  const { content } = message;

  if (typeof content !== 'string') {
    if (!content?.length) {
      return { role: 'tool', content: '', tool_call_id: message.tool_call_id };
    }
    if (
      !Array.isArray(content) ||
      content.some(block => block.type !== 'text')
    ) {
      throw new Error(
        'The content type of tool message can only be "text" in the Orchestration Client.'
      );
    }
  }

  return {
    role: 'tool',
    content: cloneMessageContent(content) as ChatMessageContent,
    tool_call_id: message.tool_call_id
  };
}

/**
 * Maps LangChain messages to orchestration messages.
 * @param messages - The LangChain messages to map.
 * @returns The orchestration messages mapped from LangChain messages.
 * @internal
 */
export function mapLangChainMessagesToOrchestrationMessages(
  messages: BaseMessage[]
): ChatMessage[] {
  return messages.map(mapBaseMessageToChatMessage);
}

function messageSupportsCacheControl(message: ChatMessage): boolean {
  return (
    message.role === 'system' ||
    message.role === 'user' ||
    message.role === 'developer'
  );
}

/**
 * Applies a cache breakpoint to the last cacheable block of the last applicable message in place.
 * Skips tool and assistant messages, as cache_control is not supported on these message types
 * across all supported model families.
 * @param messages - The orchestration messages to mutate.
 * @param cacheControl - The cache control directive to apply.
 * @internal
 */
export function applyCacheControlToLastMessage(
  messages: ChatMessage[],
  cacheControl: CacheControl
): void {
  const message = messages.findLast(messageSupportsCacheControl);
  if (!message) {
    return;
  }

  if (Array.isArray(message.content)) {
    const isUserMessage = message.role === 'user';
    const block = message.content.findLast(
      b =>
        b &&
        typeof b === 'object' &&
        (b.type === 'text' ||
          (isUserMessage && (b.type === 'image_url' || b.type === 'file')))
    );
    if (block) {
      block.cache_control = cacheControl;
    }
  } else if (typeof message.content === 'string') {
    message.content = [
      {
        type: 'text',
        text: message.content,
        cache_control: cacheControl
      }
    ];
  }
}

/**
 * Maps {@link MessageToolCalls} to LangChain's {@link ToolCall}.
 * @param toolCalls - The {@link MessageToolCalls} response.
 * @returns The LangChain {@link ToolCall}.
 */
function mapOrchestrationToLangChainToolCall(
  toolCalls?: MessageToolCalls
): ToolCall[] | undefined {
  return toolCalls?.map(toolCall => ({
    id: toolCall.id,
    name: toolCall.function.name,
    args: JSON.parse(toolCall.function.arguments),
    type: 'tool_call'
  }));
}

/**
 * Maps {@link OrchestrationToolCallChunk} to LangChain's {@link ToolCallChunk}.
 * @param toolCallChunks - The {@link OrchestrationToolCallChunk} in a stream response chunk.
 * @returns An array of LangChain {@link ToolCallChunk}.
 */
function mapOrchestrationToLangChainToolCallChunk(
  toolCallChunks: OrchestrationToolCallChunk[]
): ToolCallChunk[] {
  return toolCallChunks.map(chunk => ({
    name: chunk.function?.name,
    args: chunk.function?.arguments,
    id: chunk.id,
    index: chunk.index,
    type: 'tool_call_chunk'
  }));
}

/**
 * Builds the LangChain `usage_metadata` shape from an orchestration {@link TokenUsage}.
 * @param usage - The orchestration token usage.
 * @returns The LangChain `usage_metadata` object.
 */
function buildUsageMetadata(usage: TokenUsage): {
  input_tokens: number;
  output_tokens: number;
  total_tokens: number;
  input_token_details?: { cache_read: number; cache_creation: number };
  output_token_details?: { reasoning: number };
} {
  const reasoning = usage.completion_tokens_details?.reasoning_tokens;

  return {
    input_tokens: usage.prompt_tokens,
    output_tokens: usage.completion_tokens,
    total_tokens: usage.total_tokens,
    ...(usage.prompt_tokens_details?.cached_tokens !== undefined && {
      input_token_details: {
        cache_read: usage.prompt_tokens_details.cached_tokens ?? 0,
        cache_creation: usage.prompt_tokens_details.cache_creation_tokens ?? 0
      }
    }),
    ...(reasoning !== undefined && {
      output_token_details: { reasoning }
    })
  };
}

/**
 * Maps the completion response to a {@link ChatResult}.
 * @param completionResponse - The completion response to map.
 * @returns The mapped {@link ChatResult}.
 * @internal
 */
export function mapOutputToChatResult(
  completionResponse: CompletionPostResponse
): ChatResult {
  const {
    final_result,
    intermediate_results,
    intermediate_failures,
    request_id
  } = completionResponse;
  const { choices, created, id, model, object, usage, system_fingerprint } =
    final_result;
  const tokenUsage = {
    completionTokens: usage?.completion_tokens ?? 0,
    promptTokens: usage?.prompt_tokens ?? 0,
    totalTokens: usage?.total_tokens ?? 0
  };
  return {
    generations: choices.map(choice => ({
      text: choice.message.content ?? '',
      message: new AIMessage({
        content: choice.message.content ?? '',
        tool_calls: mapOrchestrationToLangChainToolCall(
          choice.message.tool_calls
        ),
        additional_kwargs: {
          tool_calls: choice.message.tool_calls,
          intermediate_results,
          ...(intermediate_failures && { intermediate_failures }),
          ...(choice.message.reasoning_content?.length && {
            reasoning_content: choice.message.reasoning_content
          })
        },
        response_metadata: { tokenUsage },
        usage_metadata: usage
          ? buildUsageMetadata(usage)
          : { input_tokens: 0, output_tokens: 0, total_tokens: 0 }
      }),
      generationInfo: {
        finish_reason: choice.finish_reason,
        index: choice.index,
        tool_calls: choice.message.tool_calls,
        request_id
      }
    })),
    llmOutput: {
      created,
      id,
      model,
      object,
      system_fingerprint,
      tokenUsage
    }
  };
}

/**
 * @internal
 */
function isToolDefinitionLike(
  tool: ChatOrchestrationToolType
): tool is ChatCompletionTool | ToolDefinition {
  return (
    typeof tool === 'object' &&
    tool !== null &&
    'type' in tool &&
    'function' in tool &&
    tool.function !== null &&
    'name' in tool.function
  );
}

/**
 * Converts orchestration stream chunk to a LangChain message chunk.
 * @param chunk - The orchestration stream chunk.
 * @returns An {@link AIMessageChunk}.
 * @internal
 */
export function mapOrchestrationChunkToLangChainMessageChunk(
  chunk: OrchestrationStreamChunkResponse
): AIMessageChunk {
  const choice = chunk._data.final_result?.choices[0];
  const content = chunk.getDeltaContent() ?? '';
  const deltaReasoning = choice?.delta.reasoning_content;
  // Reasoning signatures have replacement semantics in orchestration, so they are
  // attached once from the merged response rather than concatenated across deltas.
  const reasoningContent = deltaReasoning?.some(block => block.content)
    ? deltaReasoning.map(({ signature: _signature, ...block }, index) => ({
        ...block,
        index
      }))
    : undefined;
  const toolCallChunks = choice?.delta.tool_calls;
  const usage = chunk.getTokenUsage();
  return new AIMessageChunk({
    content,
    additional_kwargs: {
      ...(reasoningContent && { reasoning_content: reasoningContent })
    },
    ...(toolCallChunks && {
      tool_call_chunks: mapOrchestrationToLangChainToolCallChunk(toolCallChunks)
    }),
    ...(usage && { usage_metadata: buildUsageMetadata(usage) })
  });
}

/**
 * Emits accumulated stream metadata once, after the orchestration stream has merged it.
 * This avoids feeding repeated or replacement-semantics snapshots (intermediate metadata
 * and reasoning signatures) into LangChain's additive `concat()`.
 * @param response - The accumulated orchestration response.
 * @returns A metadata-only message chunk, or `undefined` if there is no metadata to emit.
 * @internal
 */
export function mapStreamMetadataToLangChainMessageChunk(
  response: Partial<CompletionPostResponse>
): AIMessageChunk | undefined {
  const reasoningSignatures =
    response.final_result?.choices[0]?.message.reasoning_content
      ?.map((block, index) =>
        block.signature ? { index, signature: block.signature } : undefined
      )
      .filter(block => block !== undefined);

  const additional_kwargs = {
    ...(response.intermediate_results && {
      intermediate_results: response.intermediate_results
    }),
    ...(response.intermediate_failures?.length && {
      intermediate_failures: response.intermediate_failures
    }),
    ...(reasoningSignatures?.length && {
      reasoning_content: reasoningSignatures
    })
  };

  if (!Object.keys(additional_kwargs).length) {
    return undefined;
  }

  return new AIMessageChunk({
    content: '',
    additional_kwargs
  });
}
