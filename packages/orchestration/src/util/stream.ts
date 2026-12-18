import { createLogger } from '@sap-cloud-sdk/util';

import type {
  ChatDelta,
  ChoiceLogprobs,
  CompletionPostResponseStreaming,
  Error as OrchestrationError,
  ErrorStreaming,
  LlmChoice,
  LlmChoiceStreaming,
  LlmModuleResult,
  LLMModuleResultStreaming,
  MessageToolCall,
  ModuleResults,
  ModuleResultsStreaming,
  ReasoningBlock,
  ResponseChatMessage,
  TokenUsage,
  ToolCallChunk
} from '../client/api/schema/index.ts';
import type { OrchestrationStreamChunkResponse } from '../orchestration-stream-chunk-response.ts';
import type { OrchestrationStreamResponse } from '../orchestration-stream-response.ts';

const logger = createLogger({
  package: 'orchestration',
  messageContext: 'stream-util'
});

/**
 * @internal
 */
export function mergeStreamResponse(
  response: OrchestrationStreamResponse<OrchestrationStreamChunkResponse>,
  chunk: CompletionPostResponseStreaming
): void {
  const data = response._data;
  data.request_id = chunk.request_id;
  data.intermediate_results = mergeModuleResults(
    data.intermediate_results,
    chunk.intermediate_results
  );
  data.intermediate_failures = mergeIntermediateFailures(
    data.intermediate_failures,
    chunk.intermediate_failures
  );
  data.final_result = mergeLlmModule(data.final_result, chunk.final_result);
}

function mergeIntermediateFailures(
  existing: OrchestrationError[] | undefined,
  incoming: ErrorStreaming[] | undefined
): OrchestrationError[] | undefined {
  if (!incoming || incoming.length === 0) {
    return existing;
  }

  if (!existing || existing.length === 0) {
    return incoming.map(error => ({
      ...error,
      intermediate_results: error.intermediate_results
        ? mergeModuleResults(undefined, error.intermediate_results)
        : undefined
    }));
  }

  // Deduplicate messages with structural equality checks
  const existingSet = new Set(
    existing.map(f => JSON.stringify([f.request_id, f.code, f.message]))
  );
  for (const error of incoming) {
    const key = JSON.stringify([error.request_id, error.code, error.message]);
    if (!existingSet.has(key)) {
      existingSet.add(key);
      existing.push({
        ...error,
        intermediate_results: error.intermediate_results
          ? mergeModuleResults(undefined, error.intermediate_results)
          : undefined
      });
    }
  }
  return existing;
}

function mergeModuleResults(
  existing: ModuleResults | undefined,
  incoming: ModuleResultsStreaming | undefined
): ModuleResults {
  const mergedModuleResults = existing ?? {};
  if (!incoming) {
    return mergedModuleResults;
  }
  for (const [moduleName, moduleResult] of Object.entries(incoming)) {
    switch (moduleName) {
      case 'llm':
        mergedModuleResults[moduleName] = mergeLlmModule(
          mergedModuleResults[moduleName],
          moduleResult
        );
        break;
      case 'output_unmasking':
        mergedModuleResults[moduleName] = mergeLlmChoices(
          mergedModuleResults[moduleName],
          moduleResult
        );
        break;
      default:
        mergedModuleResults[moduleName] = moduleResult;
    }
  }
  return mergedModuleResults;
}

function mergeLlmModule(
  existing: LlmModuleResult | undefined,
  incoming: LLMModuleResultStreaming | undefined
): LlmModuleResult | undefined {
  if (!incoming) {
    return existing;
  }
  const usage = mergeTokenUsage(existing?.usage, incoming.usage);
  const choices = mergeLlmChoices(existing?.choices, incoming.choices);
  if (!existing) {
    return {
      ...incoming,
      usage,
      choices
    };
  }
  Object.assign(existing, incoming);
  existing.usage = usage;
  existing.choices = choices;
  return existing;
}

function mergeTokenUsage(
  existing: TokenUsage | undefined,
  incoming: TokenUsage | undefined
): TokenUsage {
  if (!incoming) {
    return (
      existing ?? {
        prompt_tokens: 0,
        completion_tokens: 0,
        total_tokens: 0
      }
    );
  }
  logger.debug(`Token usage: ${JSON.stringify(incoming)}`);
  return {
    // Keep every field the service sent, e.g. `prompt_tokens_details` and
    // `completion_tokens_details`, instead of only the three flat counters.
    ...existing,
    ...incoming,
    prompt_tokens: incoming.prompt_tokens ?? existing?.prompt_tokens ?? 0,
    completion_tokens:
      incoming.completion_tokens ?? existing?.completion_tokens ?? 0,
    total_tokens: incoming.total_tokens ?? existing?.total_tokens ?? 0
  };
}

function mergeLlmChoices(
  existing: LlmChoice[] | undefined,
  incoming: LlmChoiceStreaming[] | undefined
): LlmChoice[] {
  const mergedChoices = existing ?? [];
  if (!incoming?.length) {
    return mergedChoices;
  }
  for (const choice of incoming) {
    const existingChoice = mergedChoices.find(c => c.index === choice.index);
    if (existingChoice) {
      // Merge existing choice with incoming choice
      existingChoice.finish_reason = handleFinishReason(
        existingChoice.finish_reason,
        choice.finish_reason,
        choice.index
      );
      const logprobs = mergeLogProbs(existingChoice.logprobs, choice.logprobs);
      if (logprobs !== undefined) {
        existingChoice.logprobs = logprobs;
      }
      mergeMessage(existingChoice.message, choice.delta);
    } else {
      // Add new choice
      mergedChoices.push(transformStreamingChoice(choice));
    }
  }
  return mergedChoices;
}

function mergeMessage(
  existing: ResponseChatMessage,
  incoming: ChatDelta | undefined
): ResponseChatMessage {
  if (!incoming) {
    return existing;
  }
  if (incoming.content) {
    existing.content = (existing.content ?? '') + incoming.content;
  }
  const toolCalls = mergeToolCalls(existing.tool_calls, incoming.tool_calls);
  if (toolCalls !== undefined) {
    existing.tool_calls = toolCalls;
  }
  if (incoming.refusal !== undefined) {
    existing.refusal = incoming.refusal;
  }
  const reasoningContent = mergeReasoningBlocks(
    existing.reasoning_content,
    incoming.reasoning_content
  );
  if (reasoningContent !== undefined) {
    existing.reasoning_content = reasoningContent;
  }
  return existing;
}

function mergeToolCalls(
  existing: MessageToolCall[] | undefined,
  incoming: ToolCallChunk[] | undefined
): MessageToolCall[] | undefined {
  if (!incoming || incoming.length === 0) {
    return existing;
  }
  if (!existing || existing.length === 0) {
    return transformStreamingToolCalls(incoming);
  }
  for (const toolCall of incoming) {
    const existingToolCall = existing.find(tc => tc.index === toolCall.index);
    if (existingToolCall) {
      // Merge existing tool call with incoming tool call
      existingToolCall.function.name =
        toolCall.function?.name ?? existingToolCall.function.name;
      if (toolCall.function?.arguments) {
        existingToolCall.function.arguments += toolCall.function.arguments;
      }
    } else {
      // Add new tool call
      existing.push(transformStreamingToolCall(toolCall));
    }
  }
  return existing;
}

function mergeReasoningBlocks(
  existing: ReasoningBlock[] | undefined,
  incoming: ReasoningBlock[] | undefined
): ReasoningBlock[] | undefined {
  if (!incoming?.length) {
    return existing;
  }
  if (!existing?.length) {
    return incoming.map(block => ({ ...block }));
  }

  for (let i = 0; i < incoming.length; i++) {
    const block = incoming[i];
    if (i < existing.length) {
      existing[i].content = (existing[i].content ?? '') + (block.content ?? '');
      if (block.signature) {
        existing[i].signature = block.signature;
      }
    } else {
      existing.push({ ...block });
    }
  }
  return existing;
}

function cloneLogProbs(
  logprobs: ChoiceLogprobs | undefined
): ChoiceLogprobs | undefined {
  if (!logprobs) {
    return undefined;
  }
  return {
    ...(logprobs.content && { content: [...logprobs.content] }),
    ...(logprobs.refusal && { refusal: [...logprobs.refusal] })
  };
}

function mergeLogProbs(
  existing: ChoiceLogprobs | undefined,
  incoming: ChoiceLogprobs | undefined
): ChoiceLogprobs | undefined {
  if (!incoming) {
    return existing;
  }
  if (!existing) {
    return cloneLogProbs(incoming);
  }
  if (incoming.content?.length) {
    if (existing.content) {
      existing.content.push(...incoming.content);
    } else {
      existing.content = [...incoming.content];
    }
  }
  if (incoming.refusal?.length) {
    if (existing.refusal) {
      existing.refusal.push(...incoming.refusal);
    } else {
      existing.refusal = [...incoming.refusal];
    }
  }
  return existing;
}

function handleFinishReason(
  existing: string | undefined,
  incoming: string | undefined,
  choiceIndex: number
): string {
  if (!incoming) {
    return existing ?? '';
  }

  switch (incoming) {
    case 'content_filter':
      logger.error(
        `Choice ${choiceIndex}: Stream finished with content filter hit.`
      );
      break;
    case 'length':
      logger.error(
        `Choice ${choiceIndex}: Stream finished with token length exceeded.`
      );
      break;
    case 'stop':
    case 'tool_calls':
    case 'function_call':
      logger.debug(`Choice ${choiceIndex}: Stream finished.`);
      break;
    default:
      logger.error(
        `Choice ${choiceIndex}: Stream finished with unknown reason '${incoming}'.`
      );
  }

  return incoming;
}

function transformStreamingChoice(choice: LlmChoiceStreaming): LlmChoice {
  return {
    index: choice.index,
    message: {
      role: 'assistant',
      content: choice.delta.content,
      tool_calls: transformStreamingToolCalls(choice.delta.tool_calls),
      refusal: choice.delta.refusal,
      reasoning_content: choice.delta.reasoning_content?.map(block => ({
        ...block
      }))
    },
    finish_reason: choice.finish_reason ?? '',
    logprobs: cloneLogProbs(choice.logprobs)
  };
}

function transformStreamingToolCalls(
  toolCalls: ToolCallChunk[] | undefined
): MessageToolCall[] | undefined {
  if (!toolCalls || toolCalls.length === 0) {
    return undefined;
  }
  return toolCalls?.map(toolCall => transformStreamingToolCall(toolCall));
}

function transformStreamingToolCall(toolCall: ToolCallChunk): MessageToolCall {
  return {
    index: toolCall.index,
    id: toolCall.id ?? '',
    type: toolCall.type ?? 'function',
    function: {
      name: toolCall.function?.name ?? '',
      arguments: toolCall.function?.arguments ?? ''
    }
  };
}
