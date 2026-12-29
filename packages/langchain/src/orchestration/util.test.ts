import { OrchestrationStreamChunkResponse } from '@sap-ai-sdk/orchestration';
import { createLogger } from '@sap-cloud-sdk/util';

import {
  AIMessage,
  FunctionMessage,
  AIMessageChunk,
  HumanMessage,
  SystemMessage,
  ToolMessage,
  mapChatMessagesToStoredMessages,
  mapStoredMessagesToChatMessages,
  type ToolMessageFields
} from '@langchain/core/messages';

import {
  addNumbersSchema,
  addNumbersSchemaV3
} from '../../../../test-util/tools.ts';
import {
  mapLangChainMessagesToOrchestrationMessages,
  mapOutputToChatResult,
  mapOrchestrationChunkToLangChainMessageChunk,
  mapStreamMetadataToLangChainMessageChunk,
  mapToolToOrchestrationFunction,
  applyCacheControlToLastMessage
} from './util.ts';

import type {
  CacheControl,
  ChatMessage,
  CompletionPostResponse,
  MessageToolCall,
  ToolCallChunk as OrchestrationToolCallChunk,
  CompletionPostResponseStreaming,
  ErrorStreaming,
  FunctionObject,
  ReasoningBlock,
  TokenUsage
} from '@sap-ai-sdk/orchestration/internal.js';

import type { ToolCallChunk } from '@langchain/core/messages/tool';

describe('mapLangChainMessagesToOrchestrationMessages', () => {
  it('should map an array of LangChain messages to Orchestration messages', () => {
    const langchainMessages = [
      new SystemMessage('System message content'),
      new HumanMessage('Human message content'),
      new AIMessage('AI message content'),
      new ToolMessage('Tool message content', 'tool_call_id')
    ];

    const result =
      mapLangChainMessagesToOrchestrationMessages(langchainMessages);

    expect(result).toEqual([
      { role: 'system', content: 'System message content' },
      { role: 'user', content: 'Human message content' },
      { role: 'assistant', content: 'AI message content' },
      {
        role: 'tool',
        content: 'Tool message content',
        tool_call_id: 'tool_call_id'
      }
    ]);
  });

  it('should throw error for unsupported message types', () => {
    const langchainMessages = [
      new FunctionMessage({
        content: 'Function message content',
        name: 'function_name'
      })
    ];

    expect(() =>
      mapLangChainMessagesToOrchestrationMessages(langchainMessages)
    ).toThrow('Unsupported message type: function');
  });
});

describe('mapBaseMessageToChatMessage', () => {
  it('should map HumanMessage to ChatMessage with user role', () => {
    const humanMessage = new HumanMessage('Human message content');

    // Since mapBaseMessageToChatMessage is internal, we'll test it through mapLangChainMessagesToOrchestrationMessages
    const result = mapLangChainMessagesToOrchestrationMessages([humanMessage]);

    expect(result[0]).toEqual({
      role: 'user',
      content: 'Human message content'
    });
  });

  it('should map HumanMessage with `image_url` to ChatMessage with user role', () => {
    const humanMessage = new HumanMessage({
      content: [
        { type: 'text', text: 'Human message content' },
        {
          type: 'image_url',
          image_url: 'https://example.com/image.jpg'
        }
      ]
    });

    const result = mapLangChainMessagesToOrchestrationMessages([humanMessage]);

    expect(result[0]).toEqual({
      role: 'user',
      content: [
        { type: 'text', text: 'Human message content' },
        {
          type: 'image_url',
          image_url: { url: 'https://example.com/image.jpg' }
        }
      ]
    });
  });

  it('should map SystemMessage to ChatMessage with system role', () => {
    const systemMessage = new SystemMessage('System message content');

    const result = mapLangChainMessagesToOrchestrationMessages([systemMessage]);

    expect(result[0]).toEqual({
      role: 'system',
      content: 'System message content'
    });
  });

  it('should clone system message content blocks so cache_control does not leak back', () => {
    const systemMessage = new SystemMessage({
      content: [{ type: 'text', text: 'System text' }]
    });
    const messages = mapLangChainMessagesToOrchestrationMessages([
      systemMessage
    ]);

    applyCacheControlToLastMessage(messages, { type: 'ephemeral', ttl: '5m' });

    expect(messages[0].content).toEqual([
      {
        type: 'text',
        text: 'System text',
        cache_control: { type: 'ephemeral', ttl: '5m' }
      }
    ]);
    expect(systemMessage.content).toEqual([
      { type: 'text', text: 'System text' }
    ]);
  });

  it('should map AIMessage to ChatMessage with assistant role', () => {
    const aiMessage = new AIMessage('AI message content');

    const result = mapLangChainMessagesToOrchestrationMessages([aiMessage]);

    expect(result[0]).toEqual({
      role: 'assistant',
      content: 'AI message content'
    });
  });

  it('should round-trip reasoning_content from additional_kwargs into AssistantChatMessage', () => {
    const rawBlocks = [{ content: 'Let me think.', signature: 'sig123' }];
    const aiMessage = new AIMessage({
      content: [
        { type: 'reasoning', reasoning: 'Let me think.' },
        { type: 'text', text: 'The answer is 42.' }
      ],
      additional_kwargs: { reasoning_content: rawBlocks }
    });

    const result = mapLangChainMessagesToOrchestrationMessages([aiMessage]);

    expect(result[0]).toEqual({
      role: 'assistant',
      content: 'The answer is 42.',
      reasoning_content: rawBlocks
    });
  });

  it('strips merge indices and intermediate metadata before sending messages to orchestration', () => {
    const reasoning = [
      { index: 0, content: 'Thinking.', signature: 'sig' },
      { index: 1, signature: 'encrypted-only' }
    ];
    const message = new AIMessageChunk({
      content: 'Answer.',
      additional_kwargs: {
        reasoning_content: reasoning,
        intermediate_results: { llm: { model: 'model' } },
        intermediate_failures: [{ code: 500 }]
      },
      tool_call_chunks: [
        {
          index: 0,
          id: 'call',
          name: 'test',
          args: '{"a":1}',
          type: 'tool_call_chunk'
        }
      ]
    });

    const mapped = mapLangChainMessagesToOrchestrationMessages([message]);
    expect(mapped).toEqual([
      {
        role: 'assistant',
        content: 'Answer.',
        reasoning_content: [
          { content: 'Thinking.', signature: 'sig' },
          { signature: 'encrypted-only' }
        ],
        tool_calls: [
          {
            id: 'call',
            type: 'function',
            function: { name: 'test', arguments: '{"a":1}' }
          }
        ]
      }
    ]);
    expect(
      Object.hasOwn(
        (mapped[0] as { reasoning_content: Record<string, unknown>[] })
          .reasoning_content[1],
        'content'
      )
    ).toBe(false);
    expect(message.additional_kwargs.reasoning_content).toEqual(reasoning);
  });

  it('does not forward reasoning from content and warns when additional_kwargs has none', () => {
    const logger = createLogger({
      package: 'langchain',
      messageContext: 'orchestration-util'
    });
    const warnSpy = vi.spyOn(logger, 'warn');

    const aiMessage = new AIMessage({
      content: [
        { type: 'reasoning', reasoning: 'Thinking hard.' },
        { type: 'text', text: 'Result.' }
      ]
    });

    const result = mapLangChainMessagesToOrchestrationMessages([aiMessage]);

    expect(result[0]).toEqual({
      role: 'assistant',
      content: 'Result.'
    });
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining('Reasoning blocks found in message content')
    );
    warnSpy.mockRestore();
  });

  it('does not warn when reasoning is provided via additional_kwargs', () => {
    const logger = createLogger({
      package: 'langchain',
      messageContext: 'orchestration-util'
    });
    const warnSpy = vi.spyOn(logger, 'warn');

    const aiMessage = new AIMessage({
      content: [
        { type: 'reasoning', reasoning: 'Let me think.' },
        { type: 'text', text: 'The answer is 42.' }
      ],
      additional_kwargs: {
        reasoning_content: [{ content: 'Let me think.', signature: 'sig123' }]
      }
    });

    mapLangChainMessagesToOrchestrationMessages([aiMessage]);

    expect(warnSpy).not.toHaveBeenCalled();
    warnSpy.mockRestore();
  });

  it('should not include reasoning_content when AIMessage has no reasoning', () => {
    const aiMessage = new AIMessage('Plain answer.');

    const result = mapLangChainMessagesToOrchestrationMessages([aiMessage]);

    expect(result[0]).toEqual({
      role: 'assistant',
      content: 'Plain answer.'
    });
  });

  it('should map ToolMessage to ChatMessage with tool role', () => {
    const toolMessage = new ToolMessage('Tool message content', 'tool_call_id');
    const result = mapLangChainMessagesToOrchestrationMessages([toolMessage]);
    expect(result[0]).toEqual({
      role: 'tool',
      content: 'Tool message content',
      tool_call_id: 'tool_call_id'
    });
  });

  it('should coerce empty array content [] to empty string for ToolMessage', () => {
    const toolMessage = new ToolMessage({
      content: [],
      tool_call_id: 'tool_call_id'
    });
    const result = mapLangChainMessagesToOrchestrationMessages([toolMessage]);
    expect(result[0]).toEqual({
      role: 'tool',
      content: '',
      tool_call_id: 'tool_call_id'
    });
  });

  it('should coerce null content to empty string for ToolMessage', () => {
    const toolMessage = new ToolMessage({
      content: null,
      tool_call_id: 'tool_call_id'
    } as unknown as ToolMessageFields);
    const result = mapLangChainMessagesToOrchestrationMessages([toolMessage]);
    expect(result[0]).toEqual({
      role: 'tool',
      content: '',
      tool_call_id: 'tool_call_id'
    });
  });

  it('should coerce undefined content to empty string for ToolMessage', () => {
    const toolMessage = new ToolMessage({
      content: undefined,
      tool_call_id: 'tool_call_id'
    });
    const result = mapLangChainMessagesToOrchestrationMessages([toolMessage]);
    expect(result[0]).toEqual({
      role: 'tool',
      content: '',
      tool_call_id: 'tool_call_id'
    });
  });

  it('should coerce non-array object content to empty string for ToolMessage', () => {
    const toolMessage = new ToolMessage({
      content: {} as unknown as ToolMessageFields['content'],
      tool_call_id: 'tool_call_id'
    });
    const result = mapLangChainMessagesToOrchestrationMessages([toolMessage]);
    expect(result[0]).toEqual({
      role: 'tool',
      content: '',
      tool_call_id: 'tool_call_id'
    });
  });

  it('should throw error when mapping SystemMessage with unsupported content type like `image_url`', () => {
    const systemMessage = new SystemMessage({
      content: [
        { type: 'text', text: 'System text' },
        {
          type: 'image_url',
          image_url: { url: 'https://example.com/image.jpg' }
        }
      ]
    });

    expect(() =>
      mapLangChainMessagesToOrchestrationMessages([systemMessage])
    ).toThrow(
      'The content type of system message can only be "text" in the Orchestration Client.'
    );
  });

  it('should throw error when mapping ToolMessage with unsupported content type like `image_url`', () => {
    const toolMessage = new ToolMessage({
      content: [
        { type: 'text', text: 'System text' },
        {
          type: 'image_url',
          image_url: { url: 'https://example.com/image.jpg' }
        }
      ],
      tool_call_id: 'tool_call_id'
    });

    expect(() =>
      mapLangChainMessagesToOrchestrationMessages([toolMessage])
    ).toThrow(
      'The content type of tool message can only be "text" in the Orchestration Client.'
    );
  });
});

describe('mapOutputToChatResult', () => {
  it('should map CompletionPostResponse to ChatResult', () => {
    const completionResponse: CompletionPostResponse = {
      final_result: {
        id: 'test-id',
        object: 'chat.completion',
        created: 1634840000,
        model: 'test-model',
        choices: [
          {
            message: {
              content: 'Test content',
              role: 'assistant'
            },
            finish_reason: 'stop',
            index: 0
          }
        ],
        usage: {
          completion_tokens: 10,
          prompt_tokens: 20,
          total_tokens: 30
        }
      },
      request_id: 'req-123',
      intermediate_results: {}
    };

    const result = mapOutputToChatResult(completionResponse);

    expect(result.generations).toHaveLength(1);
    expect(result.generations[0].text).toBe('Test content');
    expect(result.generations[0].message.content).toBe('Test content');
    expect(result.generations[0].generationInfo).toEqual({
      finish_reason: 'stop',
      index: 0,
      request_id: 'req-123',
      tool_calls: undefined
    });
    expect(result.llmOutput).toEqual({
      created: 1634840000,
      id: 'test-id',
      model: 'test-model',
      object: 'chat.completion',
      tokenUsage: {
        completionTokens: 10,
        promptTokens: 20,
        totalTokens: 30
      }
    });
  });

  it('should map tool_calls correctly', () => {
    const toolCallData: MessageToolCall = {
      id: 'call-123',
      type: 'function',
      function: {
        name: 'test_function',
        arguments: '{"arg1":"value1"}'
      }
    };

    const completionResponse: CompletionPostResponse = {
      final_result: {
        id: 'test-id',
        object: 'chat.completion',
        created: 1634840000,
        model: 'test-model',
        choices: [
          {
            index: 0,
            message: {
              content: 'Test content',
              role: 'assistant',
              tool_calls: [toolCallData]
            },
            finish_reason: 'tool_calls'
          }
        ],
        usage: {
          completion_tokens: 10,
          prompt_tokens: 20,
          total_tokens: 30
        }
      },
      request_id: 'req-123',
      intermediate_results: {}
    };

    const result = mapOutputToChatResult(completionResponse);

    const message = result.generations[0].message;
    expect.assert(AIMessage.isInstance(message));
    expect(message.tool_calls).toEqual([
      {
        id: 'call-123',
        name: 'test_function',
        args: { arg1: 'value1' },
        type: 'tool_call'
      }
    ]);
  });

  it('should preserve prompt token details in response metadata', () => {
    const completionResponse: CompletionPostResponse = {
      final_result: {
        id: 'test-id',
        object: 'chat.completion',
        created: 1634840000,
        model: 'test-model',
        choices: [
          {
            message: {
              content: 'Test content',
              role: 'assistant'
            },
            finish_reason: 'stop',
            index: 0
          }
        ],
        usage: {
          completion_tokens: 10,
          prompt_tokens: 20,
          total_tokens: 30,
          prompt_tokens_details: {
            cached_tokens: 15,
            cache_creation_tokens: 5
          }
        }
      },
      request_id: 'req-123',
      intermediate_results: {}
    };

    const result = mapOutputToChatResult(completionResponse);
    const message = result.generations[0].message;
    expect.assert(AIMessage.isInstance(message));

    expect(message.response_metadata).toEqual({
      tokenUsage: {
        completionTokens: 10,
        promptTokens: 20,
        totalTokens: 30
      }
    });

    expect(message.usage_metadata).toEqual({
      input_tokens: 20,
      output_tokens: 10,
      total_tokens: 30,
      input_token_details: {
        cache_read: 15,
        cache_creation: 5
      }
    });
  });

  it('should map reasoning tokens to output_token_details', () => {
    const completionResponse: CompletionPostResponse = {
      final_result: {
        id: 'test-id',
        object: 'chat.completion',
        created: 1634840000,
        model: 'test-model',
        choices: [
          {
            message: {
              content: 'Test content',
              role: 'assistant'
            },
            finish_reason: 'stop',
            index: 0
          }
        ],
        usage: {
          completion_tokens: 42,
          prompt_tokens: 20,
          total_tokens: 62,
          completion_tokens_details: {
            reasoning_tokens: 7
          }
        }
      },
      request_id: 'req-123',
      intermediate_results: {}
    };

    const result = mapOutputToChatResult(completionResponse);
    const message = result.generations[0].message;
    expect.assert(AIMessage.isInstance(message));

    expect(message.usage_metadata).toEqual({
      input_tokens: 20,
      output_tokens: 42,
      total_tokens: 62,
      output_token_details: {
        reasoning: 7
      }
    });
  });

  it('should map cache and reasoning token details together', () => {
    const completionResponse: CompletionPostResponse = {
      final_result: {
        id: 'test-id',
        object: 'chat.completion',
        created: 1634840000,
        model: 'test-model',
        choices: [
          {
            message: {
              content: 'Test content',
              role: 'assistant'
            },
            finish_reason: 'stop',
            index: 0
          }
        ],
        usage: {
          completion_tokens: 42,
          prompt_tokens: 20,
          total_tokens: 62,
          prompt_tokens_details: {
            cached_tokens: 12,
            cache_creation_tokens: 3
          },
          completion_tokens_details: {
            reasoning_tokens: 4
          }
        }
      },
      request_id: 'req-123',
      intermediate_results: {}
    };

    const result = mapOutputToChatResult(completionResponse);
    const message = result.generations[0].message;
    expect.assert(AIMessage.isInstance(message));

    expect(message.usage_metadata).toEqual({
      input_tokens: 20,
      output_tokens: 42,
      total_tokens: 62,
      input_token_details: {
        cache_read: 12,
        cache_creation: 3
      },
      output_token_details: {
        reasoning: 4
      }
    });
  });

  it('should omit output_token_details when reasoning_tokens is absent', () => {
    const completionResponse: CompletionPostResponse = {
      final_result: {
        id: 'test-id',
        object: 'chat.completion',
        created: 1634840000,
        model: 'test-model',
        choices: [
          {
            message: { content: 'Test content', role: 'assistant' },
            finish_reason: 'stop',
            index: 0
          }
        ],
        usage: {
          completion_tokens: 5,
          prompt_tokens: 5,
          total_tokens: 10,
          // Sibling field present, reasoning_tokens omitted.
          completion_tokens_details: {
            accepted_prediction_tokens: 2
          }
        }
      },
      request_id: 'req-123',
      intermediate_results: {}
    };

    const result = mapOutputToChatResult(completionResponse);
    const message = result.generations[0].message;
    expect.assert(AIMessage.isInstance(message));

    expect(message.usage_metadata?.output_token_details).toBeUndefined();
  });

  it('surfaces reasoning_content in additional_kwargs, content stays plain answer text', () => {
    const completionResponse: CompletionPostResponse = {
      final_result: {
        id: 'test-id',
        object: 'chat.completion',
        created: 1634840000,
        model: 'test-model',
        choices: [
          {
            message: {
              content: 'The answer is 42.',
              role: 'assistant',
              reasoning_content: [
                { content: 'Let me think step by step.' },
                { content: 'I concluded it is 42.' }
              ]
            },
            finish_reason: 'stop',
            index: 0
          }
        ],
        usage: { completion_tokens: 10, prompt_tokens: 5, total_tokens: 15 }
      },
      request_id: 'req-123',
      intermediate_results: {}
    };

    const result = mapOutputToChatResult(completionResponse);
    const message = result.generations[0].message;

    expect(message.content).toBe('The answer is 42.');
    expect(message.additional_kwargs.reasoning_content).toEqual([
      { content: 'Let me think step by step.' },
      { content: 'I concluded it is 42.' }
    ]);
  });

  it('keeps content-less reasoning blocks (encrypted/redacted thinking) in additional_kwargs', () => {
    const completionResponse: CompletionPostResponse = {
      final_result: {
        id: 'test-id',
        object: 'chat.completion',
        created: 1634840000,
        model: 'test-model',
        choices: [
          {
            message: {
              content: 'The answer is 42.',
              role: 'assistant',
              reasoning_content: [
                { content: 'Visible thinking.' },
                { signature: 'encrypted-sig' }
              ]
            },
            finish_reason: 'stop',
            index: 0
          }
        ],
        usage: { completion_tokens: 10, prompt_tokens: 5, total_tokens: 15 }
      },
      request_id: 'req-123',
      intermediate_results: {}
    };

    const result = mapOutputToChatResult(completionResponse);
    const message = result.generations[0].message;

    expect(message.content).toBe('The answer is 42.');
    expect(message.additional_kwargs.reasoning_content).toEqual([
      { content: 'Visible thinking.' },
      { signature: 'encrypted-sig' }
    ]);
  });

  it('falls back to plain string content when reasoning_content is absent', () => {
    const completionResponse: CompletionPostResponse = {
      final_result: {
        id: 'test-id',
        object: 'chat.completion',
        created: 1634840000,
        model: 'test-model',
        choices: [
          {
            message: { content: 'Hello world', role: 'assistant' },
            finish_reason: 'stop',
            index: 0
          }
        ],
        usage: { completion_tokens: 5, prompt_tokens: 3, total_tokens: 8 }
      },
      request_id: 'req-123',
      intermediate_results: {}
    };

    const result = mapOutputToChatResult(completionResponse);
    const message = result.generations[0].message;

    expect(message.content).toBe('Hello world');
    expect(message.additional_kwargs.reasoning_content).toBeUndefined();
  });

  it('surfaces intermediate_failures in additional_kwargs for module fallback responses', () => {
    const completionResponse: CompletionPostResponse = {
      final_result: {
        id: 'test-id',
        object: 'chat.completion',
        created: 1634840000,
        model: 'test-model',
        choices: [
          {
            message: { content: 'Recovered content', role: 'assistant' },
            finish_reason: 'stop',
            index: 0
          }
        ],
        usage: { completion_tokens: 10, prompt_tokens: 20, total_tokens: 30 }
      },
      request_id: 'req-123',
      intermediate_results: {},
      intermediate_failures: [
        {
          request_id: 'req-122',
          code: 400,
          message: 'Model name must be one of [...]',
          location: 'LLM Module'
        }
      ]
    };

    const result = mapOutputToChatResult(completionResponse);
    const message = result.generations[0].message;

    expect(message.additional_kwargs.intermediate_failures).toEqual([
      {
        request_id: 'req-122',
        code: 400,
        message: 'Model name must be one of [...]',
        location: 'LLM Module'
      }
    ]);
  });

  it('preserves intermediate_failures through JSON serialization', () => {
    const failures = [
      {
        request_id: 'req-122',
        code: 400,
        message: 'Model name must be one of [...]',
        location: 'LLM Module'
      }
    ];
    const completionResponse: CompletionPostResponse = {
      final_result: {
        id: 'test-id',
        object: 'chat.completion',
        created: 1634840000,
        model: 'test-model',
        choices: [
          {
            message: { content: 'Recovered content', role: 'assistant' },
            finish_reason: 'stop',
            index: 0
          }
        ],
        usage: { completion_tokens: 10, prompt_tokens: 20, total_tokens: 30 }
      },
      request_id: 'req-123',
      intermediate_results: {},
      intermediate_failures: failures
    };

    const message =
      mapOutputToChatResult(completionResponse).generations[0].message;

    // Round-trip through LangChain's canonical message (de)serialization — not just
    // the already-plain kwargs object — to prove the metadata survives real persistence.
    const [restored] = mapStoredMessagesToChatMessages(
      mapChatMessagesToStoredMessages([message])
    );

    expect(restored.additional_kwargs.intermediate_failures).toEqual(failures);
  });
});

describe('mapToolToOrchestrationFunction', () => {
  it('should map zod v3 schemas correctly', () => {
    const expected: FunctionObject = {
      name: 'test',
      description: 'Add two numbers',
      parameters: {
        type: 'object',
        properties: {
          a: { type: 'number', description: 'The first number to be added.' },
          b: { type: 'number', description: 'The second number to be added.' }
        },
        required: ['a', 'b'],
        $schema: 'http://json-schema.org/draft-07/schema#',
        additionalProperties: false
      }
    };

    const myTool = {
      name: 'test',
      description: 'Add two numbers',
      schema: addNumbersSchemaV3
    };

    const result = mapToolToOrchestrationFunction(myTool);
    expect(result).toEqual(expected);
  });

  it('should map zod v4 schemas correctly', () => {
    const expected: FunctionObject = {
      name: 'test',
      description: 'Add two numbers',
      parameters: {
        type: 'object',
        properties: {
          a: { type: 'number', description: 'The first number to be added.' },
          b: { type: 'number', description: 'The second number to be added.' }
        },
        required: ['a', 'b'],
        $schema: 'https://json-schema.org/draft/2020-12/schema',
        additionalProperties: false
      }
    };

    const myTool = {
      name: 'test',
      description: 'Add two numbers',
      schema: addNumbersSchema
    };

    const result = mapToolToOrchestrationFunction(myTool);
    expect(result).toEqual(expected);
  });
});

describe('mapOrchestrationChunkToLangChainMessageChunk', () => {
  // oxlint-disable-next-line unicorn/consistent-function-scoping -- Keep this chunk factory beside its focused mapping tests.
  function createMockChunk(
    config: {
      content?: string;
      toolCallChunks?: OrchestrationToolCallChunk[];
      finishReason?: string;
      tokenUsage?: TokenUsage;
      reasoningBlocks?: ReasoningBlock[];
      intermediateFailures?: ErrorStreaming[];
    } = {}
  ): OrchestrationStreamChunkResponse {
    const {
      content,
      toolCallChunks,
      finishReason,
      tokenUsage,
      reasoningBlocks,
      intermediateFailures
    } = config;
    const mockData: CompletionPostResponseStreaming = {
      request_id: 'req-123',
      intermediate_results: {
        llm: {
          id: 'test-id',
          object: 'chat.completion.chunk',
          created: 1634840000,
          model: 'test-model',
          system_fingerprint: 'fp_123',
          choices: [
            {
              index: 0,
              delta: {
                role: 'assistant',
                content: content || '',
                tool_calls: toolCallChunks,
                ...(reasoningBlocks && { reasoning_content: reasoningBlocks })
              },
              finish_reason: finishReason || ''
            }
          ],
          usage: tokenUsage
        }
      },
      ...(intermediateFailures && {
        intermediate_failures: intermediateFailures
      }),
      final_result: {
        id: 'test-id',
        object: 'chat.completion.chunk',
        created: 1634840000,
        model: 'test-model',
        system_fingerprint: 'fp_123',
        choices: [
          {
            index: 0,
            delta: {
              role: 'assistant',
              content: content || '',
              tool_calls: toolCallChunks,
              ...(reasoningBlocks && { reasoning_content: reasoningBlocks })
            },
            finish_reason: finishReason || ''
          }
        ],
        usage: tokenUsage
      }
    };

    const mockChunk = new OrchestrationStreamChunkResponse(mockData);
    vi.spyOn(mockChunk, 'getDeltaContent').mockReturnValue(content);
    vi.spyOn(mockChunk, 'getDeltaToolCalls').mockReturnValue(toolCallChunks);

    return mockChunk;
  }

  it('should map a chunk with content to AIMessageChunk', () => {
    const mockChunk = createMockChunk({ content: 'Test content' });
    const result = mapOrchestrationChunkToLangChainMessageChunk(mockChunk);

    expect(result).toBeInstanceOf(AIMessageChunk);
    expect(result.content).toBe('Test content');
    expect(result.additional_kwargs).toEqual({});
    expect(result.tool_call_chunks).toEqual([]);
    expect(result).toMatchSnapshot('AIMessageChunk with content');
  });

  it('should map a chunk with tool call chunks to AIMessageChunk', () => {
    const toolCallChunk: OrchestrationToolCallChunk = {
      id: 'call-123',
      index: 0,
      type: 'function',
      function: {
        name: 'test_function',
        arguments: ''
      }
    };
    const mockChunk = createMockChunk({
      content: '',
      toolCallChunks: [toolCallChunk]
    });
    const result = mapOrchestrationChunkToLangChainMessageChunk(mockChunk);

    expect(result).toBeInstanceOf(AIMessageChunk);
    expect(result.content).toBe('');
    expect(result.tool_call_chunks).toHaveLength(1);
    const expectedToolCallChunk: ToolCallChunk = {
      id: 'call-123',
      index: 0,
      name: 'test_function',
      args: '',
      type: 'tool_call_chunk'
    };
    expect(result.tool_call_chunks?.[0]).toEqual(expectedToolCallChunk);
    expect(result).toMatchSnapshot('AIMessageChunk with tool call chunks');
  });

  it('omits usage_metadata when the chunk carries no token usage', () => {
    const result = mapOrchestrationChunkToLangChainMessageChunk(
      createMockChunk({ content: 'partial' })
    );

    expect(result.usage_metadata).toBeUndefined();
  });

  it('maps token usage on the chunk to usage_metadata', () => {
    const result = mapOrchestrationChunkToLangChainMessageChunk(
      createMockChunk({
        finishReason: 'stop',
        tokenUsage: {
          completion_tokens: 271,
          prompt_tokens: 17,
          total_tokens: 288
        }
      })
    );

    expect(result.usage_metadata).toEqual({
      input_tokens: 17,
      output_tokens: 271,
      total_tokens: 288
    });
  });

  it('maps prompt cache token details to input_token_details on the chunk', () => {
    const result = mapOrchestrationChunkToLangChainMessageChunk(
      createMockChunk({
        finishReason: 'stop',
        tokenUsage: {
          completion_tokens: 10,
          prompt_tokens: 20,
          total_tokens: 30,
          prompt_tokens_details: {
            cached_tokens: 15,
            cache_creation_tokens: 5
          }
        }
      })
    );

    expect(result.usage_metadata).toEqual({
      input_tokens: 20,
      output_tokens: 10,
      total_tokens: 30,
      input_token_details: {
        cache_read: 15,
        cache_creation: 5
      }
    });
  });

  it('maps reasoning tokens to output_token_details on the chunk', () => {
    const result = mapOrchestrationChunkToLangChainMessageChunk(
      createMockChunk({
        finishReason: 'stop',
        tokenUsage: {
          completion_tokens: 42,
          prompt_tokens: 20,
          total_tokens: 62,
          completion_tokens_details: {
            reasoning_tokens: 7
          }
        }
      })
    );

    expect(result.usage_metadata).toEqual({
      input_tokens: 20,
      output_tokens: 42,
      total_tokens: 62,
      output_token_details: {
        reasoning: 7
      }
    });
  });

  it('surfaces delta reasoning content in additional_kwargs and omits signatures from token chunks', () => {
    const mockChunk = createMockChunk({
      content: 'The answer.',
      reasoningBlocks: [{ content: 'Let me think.', signature: 'sig-abc' }]
    });

    const result = mapOrchestrationChunkToLangChainMessageChunk(mockChunk);

    expect(result.content).toBe('The answer.');
    expect(result.additional_kwargs.reasoning_content).toEqual([
      { index: 0, content: 'Let me think.' }
    ]);
  });

  it('omits signature-only reasoning blocks from token chunks and emits them via stream metadata', () => {
    const mockChunk = createMockChunk({
      content: '',
      finishReason: 'stop',
      reasoningBlocks: [{ content: '', signature: 'encrypted-sig' }]
    });

    const tokenChunk = mapOrchestrationChunkToLangChainMessageChunk(mockChunk);
    expect(tokenChunk.content).toBe('');
    expect(tokenChunk.additional_kwargs.reasoning_content).toBeUndefined();

    const metadataChunk = mapStreamMetadataToLangChainMessageChunk({
      final_result: {
        id: 'test-id',
        object: 'chat.completion',
        created: 1634840000,
        model: 'test-model',
        usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
        choices: [
          {
            index: 0,
            message: {
              role: 'assistant',
              content: '',
              reasoning_content: [{ content: '', signature: 'encrypted-sig' }]
            },
            finish_reason: 'stop'
          }
        ]
      }
    });
    expect(metadataChunk?.additional_kwargs.reasoning_content).toEqual([
      { index: 0, signature: 'encrypted-sig' }
    ]);
    const merged = tokenChunk.concat(metadataChunk!);
    expect(mapLangChainMessagesToOrchestrationMessages([merged])).toEqual([
      {
        role: 'assistant',
        content: '',
        reasoning_content: [{ signature: 'encrypted-sig' }]
      }
    ]);
  });

  it('omits reasoning_content from additional_kwargs when the delta has none', () => {
    const mockChunk = createMockChunk({ content: 'Hello' });

    const result = mapOrchestrationChunkToLangChainMessageChunk(mockChunk);

    expect(result.content).toBe('Hello');
    expect(result.additional_kwargs.reasoning_content).toBeUndefined();
  });

  it('accumulates reasoning_content across chunks and attaches merged signature once via metadata chunk', () => {
    const chunk1 = mapOrchestrationChunkToLangChainMessageChunk(
      createMockChunk({
        content: 'The ',
        reasoningBlocks: [{ content: 'Let me ', signature: 'firstSig==' }]
      })
    );
    const chunk2 = mapOrchestrationChunkToLangChainMessageChunk(
      createMockChunk({
        content: 'answer.',
        reasoningBlocks: [{ content: 'think.', signature: 'completeSig==' }]
      })
    );
    const metadata = mapStreamMetadataToLangChainMessageChunk({
      final_result: {
        id: 'test-id',
        object: 'chat.completion',
        created: 1634840000,
        model: 'test-model',
        usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
        choices: [
          {
            index: 0,
            message: {
              role: 'assistant',
              content: 'The answer.',
              reasoning_content: [
                { content: 'Let me think.', signature: 'completeSig==' }
              ]
            },
            finish_reason: 'stop'
          }
        ]
      }
    })!;

    const merged = chunk1.concat(chunk2).concat(metadata);

    expect(merged.content).toBe('The answer.');
    // Reasoning content accumulates across deltas while replacement signatures
    // are attached once from the merged orchestration response.
    expect(merged.additional_kwargs.reasoning_content).toEqual([
      { index: 0, content: 'Let me think.', signature: 'completeSig==' }
    ]);
    expect(mapLangChainMessagesToOrchestrationMessages([merged])).toEqual([
      {
        role: 'assistant',
        content: 'The answer.',
        reasoning_content: [
          { content: 'Let me think.', signature: 'completeSig==' }
        ]
      }
    ]);
  });

  it('keeps separate reasoning blocks in order and merges signatures by index', () => {
    const first = mapOrchestrationChunkToLangChainMessageChunk(
      createMockChunk({
        reasoningBlocks: [
          { content: '', signature: 'sig-1' },
          { content: 'Second.' }
        ]
      })
    );
    const metadata = mapStreamMetadataToLangChainMessageChunk({
      final_result: {
        id: 'test-id',
        object: 'chat.completion',
        created: 1634840000,
        model: 'test-model',
        usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
        choices: [
          {
            index: 0,
            message: {
              role: 'assistant',
              content: '',
              reasoning_content: [
                { content: '', signature: 'sig-1' },
                { content: 'Second.', signature: 'sig-2' }
              ]
            },
            finish_reason: 'stop'
          }
        ]
      }
    })!;
    const merged = first.concat(metadata);

    expect(merged.additional_kwargs.reasoning_content).toEqual([
      { index: 0, content: '', signature: 'sig-1' },
      { index: 1, content: 'Second.', signature: 'sig-2' }
    ]);
    expect(mapLangChainMessagesToOrchestrationMessages([merged])).toEqual([
      {
        role: 'assistant',
        content: '',
        reasoning_content: [
          { content: '', signature: 'sig-1' },
          { content: 'Second.', signature: 'sig-2' }
        ]
      }
    ]);
  });

  it('returns undefined from mapStreamMetadataToLangChainMessageChunk when there is no metadata to emit', () => {
    expect(mapStreamMetadataToLangChainMessageChunk({})).toBeUndefined();
    expect(
      mapStreamMetadataToLangChainMessageChunk({
        intermediate_failures: [],
        final_result: {
          id: 'test-id',
          object: 'chat.completion',
          created: 1634840000,
          model: 'test-model',
          usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
          choices: [
            {
              index: 0,
              message: {
                role: 'assistant',
                content: 'Answer',
                reasoning_content: [{ content: 'Thinking', signature: '' }]
              },
              finish_reason: 'stop'
            }
          ]
        }
      })
    ).toBeUndefined();
  });

  it('omits intermediate snapshots from token chunks', () => {
    const failure: ErrorStreaming = {
      request_id: 'req-122',
      code: 500,
      message: 'Model name must be one of [...]',
      location: 'LLM Module'
    };
    const result = mapOrchestrationChunkToLangChainMessageChunk(
      createMockChunk({ content: 'x', intermediateFailures: [failure] })
    );

    expect(result.additional_kwargs.intermediate_failures).toBeUndefined();
    expect(result.additional_kwargs.intermediate_results).toBeUndefined();
  });

  it('does not duplicate failures when token chunks are concatenated with final metadata', () => {
    const failure = {
      request_id: 'req-1',
      code: 500,
      message: 'First config failed',
      location: 'LLM Module'
    };
    const chunks = ['A', 'B', 'C'].map(content =>
      mapOrchestrationChunkToLangChainMessageChunk(
        createMockChunk({ content, intermediateFailures: [failure] })
      )
    );

    const metadata = mapStreamMetadataToLangChainMessageChunk({
      intermediate_failures: [failure]
    })!;
    const merged = chunks[0]
      .concat(chunks[1])
      .concat(chunks[2])
      .concat(metadata);

    expect(merged.content).toBe('ABC');
    expect(merged.additional_kwargs.intermediate_failures).toEqual([failure]);
  });

  it('preserves accumulated intermediate results without duplicating metadata', () => {
    const chunks = ['A', 'B', 'C'].map(content =>
      mapOrchestrationChunkToLangChainMessageChunk(createMockChunk({ content }))
    );

    const intermediateResults = {
      llm: {
        id: 'test-id',
        object: 'chat.completion',
        created: 1634840000,
        model: 'test-model',
        system_fingerprint: 'fp_123',
        choices: [
          {
            index: 0,
            message: { role: 'assistant' as const, content: 'ABC' },
            finish_reason: ''
          }
        ],
        usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 }
      }
    };
    const metadata = mapStreamMetadataToLangChainMessageChunk({
      intermediate_results: intermediateResults
    })!;
    const merged = chunks[0]
      .concat(chunks[1])
      .concat(chunks[2])
      .concat(metadata);

    expect(merged.additional_kwargs.intermediate_results).toEqual(
      intermediateResults
    );
  });

  it('preserves multiple intermediate_failures from the final metadata chunk via concat', () => {
    const failure1 = {
      request_id: 'req-1',
      code: 500,
      message: 'First config failed',
      location: 'LLM Module'
    };
    const failure2 = {
      request_id: 'req-2',
      code: 429,
      message: 'Second config rate limited',
      location: 'LLM Module'
    };
    const chunk1 = mapOrchestrationChunkToLangChainMessageChunk(
      createMockChunk({ content: 'A', intermediateFailures: [failure1] })
    );
    const chunk2 = mapOrchestrationChunkToLangChainMessageChunk(
      createMockChunk({ content: 'B', intermediateFailures: [failure2] })
    );

    const metadata = mapStreamMetadataToLangChainMessageChunk({
      intermediate_failures: [failure1, failure2]
    })!;
    const merged = chunk1.concat(chunk2).concat(metadata);

    // Token chunks omit snapshots, so only the final metadata chunk's failures appear.
    expect(merged.additional_kwargs.intermediate_failures).toEqual([
      failure1,
      failure2
    ]);
  });

  it('preserves failures through concat when only one chunk carries them', () => {
    const failure = {
      request_id: 'req-1',
      code: 500,
      message: 'First config failed',
      location: 'LLM Module'
    };
    const withFailure = mapStreamMetadataToLangChainMessageChunk({
      intermediate_failures: [failure]
    })!;
    const withoutFailure = mapOrchestrationChunkToLangChainMessageChunk(
      createMockChunk({ content: 'B' })
    );

    // Correctness relies on the conditional spread omitting the key (not setting
    // `undefined`): a missing key merges cleanly from either side.
    expect(
      withFailure.concat(withoutFailure).additional_kwargs.intermediate_failures
    ).toEqual([failure]);
    expect(
      withoutFailure.concat(withFailure).additional_kwargs.intermediate_failures
    ).toEqual([failure]);
  });

  it('preserves intermediate_failures and intermediate_results through JSON serialization', () => {
    const failure = {
      request_id: 'req-122',
      code: 500,
      message: 'Model name must be one of [...]',
      location: 'LLM Module'
    };
    const result = mapStreamMetadataToLangChainMessageChunk({
      intermediate_results: {
        templating: [{ role: 'user', content: 'Prompt' }]
      },
      intermediate_failures: [failure]
    })!;

    // Round-trip the whole chunk through LangChain's canonical (de)serialization.
    const [restored] = mapStoredMessagesToChatMessages(
      mapChatMessagesToStoredMessages([result])
    );

    expect(restored.additional_kwargs.intermediate_failures).toEqual([failure]);
    expect(restored.additional_kwargs.intermediate_results).toEqual(
      result.additional_kwargs.intermediate_results
    );
  });
});

describe('applyCacheControlToLastMessage', () => {
  const cacheControl: CacheControl = { type: 'ephemeral', ttl: '5m' };

  it('wraps a string user message into a text block carrying cache_control', () => {
    const messages: ChatMessage[] = [{ role: 'user', content: 'Hello' }];

    applyCacheControlToLastMessage(messages, cacheControl);

    expect(messages[0]).toEqual({
      role: 'user',
      content: [{ type: 'text', text: 'Hello', cache_control: cacheControl }]
    });
  });

  it('wraps a string system message into a text block carrying cache_control', () => {
    const messages: ChatMessage[] = [
      { role: 'system', content: 'You are helpful.' }
    ];

    applyCacheControlToLastMessage(messages, cacheControl);

    expect(messages[0]).toEqual({
      role: 'system',
      content: [
        {
          type: 'text',
          text: 'You are helpful.',
          cache_control: cacheControl
        }
      ]
    });
  });

  it('applies cache_control to the last user message when the last message is a tool message', () => {
    const messages: ChatMessage[] = [
      { role: 'user', content: 'Question?' },
      { role: 'tool', content: 'Tool result.', tool_call_id: 'call-1' }
    ];

    applyCacheControlToLastMessage(messages, cacheControl);

    expect(messages[0]).toEqual({
      role: 'user',
      content: [
        { type: 'text', text: 'Question?', cache_control: cacheControl }
      ]
    });
    expect(messages[1]).toEqual({
      role: 'tool',
      content: 'Tool result.',
      tool_call_id: 'call-1'
    });
  });

  it('applies cache_control to the last system message when the last message is a tool message', () => {
    const messages: ChatMessage[] = [
      { role: 'system', content: 'You are helpful.' },
      { role: 'tool', content: 'Tool result.', tool_call_id: 'call-1' }
    ];

    applyCacheControlToLastMessage(messages, cacheControl);

    expect(messages[0]).toEqual({
      role: 'system',
      content: [
        { type: 'text', text: 'You are helpful.', cache_control: cacheControl }
      ]
    });
  });

  it('skips assistant messages when finding the last applicable message', () => {
    const messages: ChatMessage[] = [
      { role: 'user', content: 'Call a tool.' },
      {
        role: 'assistant',
        content: '',
        tool_calls: [
          {
            id: 'tc1',
            type: 'function',
            function: { name: 'get_data', arguments: '{}' }
          }
        ]
      },
      { role: 'tool', content: 'the result', tool_call_id: 'tc1' }
    ];

    applyCacheControlToLastMessage(messages, cacheControl);

    expect(messages[0]).toEqual({
      role: 'user',
      content: [
        { type: 'text', text: 'Call a tool.', cache_control: cacheControl }
      ]
    });
  });

  it('does nothing when all messages are tool messages', () => {
    const messages: ChatMessage[] = [
      { role: 'tool', content: 'r1', tool_call_id: 'c1' },
      { role: 'tool', content: 'r2', tool_call_id: 'c2' }
    ];

    applyCacheControlToLastMessage(messages, cacheControl);

    expect(messages).toEqual([
      { role: 'tool', content: 'r1', tool_call_id: 'c1' },
      { role: 'tool', content: 'r2', tool_call_id: 'c2' }
    ]);
  });

  it('wraps a string developer message into a text block carrying cache_control', () => {
    const messages: ChatMessage[] = [
      { role: 'developer', content: 'Prefer concise answers.' }
    ];

    applyCacheControlToLastMessage(messages, cacheControl);

    expect(messages[0]).toEqual({
      role: 'developer',
      content: [
        {
          type: 'text',
          text: 'Prefer concise answers.',
          cache_control: cacheControl
        }
      ]
    });
  });

  it('attaches cache_control to the last text block of an array content', () => {
    const messages: ChatMessage[] = [
      {
        role: 'user',
        content: [
          { type: 'text', text: 'First part.' },
          { type: 'text', text: 'Second part.' }
        ]
      }
    ];

    applyCacheControlToLastMessage(messages, cacheControl);

    expect(messages[0].content).toEqual([
      { type: 'text', text: 'First part.' },
      { type: 'text', text: 'Second part.', cache_control: cacheControl }
    ]);
  });

  it('moves the breakpoint to the last cacheable block when an earlier one already has cache_control', () => {
    const existingCacheControl: CacheControl = {
      type: 'ephemeral',
      ttl: '1h'
    };
    const messages: ChatMessage[] = [
      {
        role: 'user',
        content: [
          {
            type: 'text',
            text: 'First part.',
            cache_control: existingCacheControl
          },
          { type: 'text', text: 'Second part.' }
        ]
      }
    ];

    applyCacheControlToLastMessage(messages, cacheControl);

    expect(messages[0].content).toEqual([
      {
        type: 'text',
        text: 'First part.',
        cache_control: existingCacheControl
      },
      { type: 'text', text: 'Second part.', cache_control: cacheControl }
    ]);
  });

  it('attaches cache_control only to the last message when multiple are present', () => {
    const messages: ChatMessage[] = [
      { role: 'system', content: 'You are helpful.' },
      { role: 'user', content: 'Hi.' },
      { role: 'assistant', content: 'Hello!' },
      { role: 'user', content: 'How are you?' }
    ];

    applyCacheControlToLastMessage(messages, cacheControl);

    expect(messages[0]).toEqual({
      role: 'system',
      content: 'You are helpful.'
    });
    expect(messages[1]).toEqual({ role: 'user', content: 'Hi.' });
    expect(messages[2]).toEqual({ role: 'assistant', content: 'Hello!' });
    expect(messages[3]).toEqual({
      role: 'user',
      content: [
        { type: 'text', text: 'How are you?', cache_control: cacheControl }
      ]
    });
  });

  it('falls back to image_url/file blocks for user messages without trailing text', () => {
    const messages: ChatMessage[] = [
      {
        role: 'user',
        content: [
          { type: 'text', text: 'See the image:' },
          { type: 'image_url', image_url: { url: 'https://example.com/x.png' } }
        ]
      }
    ];

    applyCacheControlToLastMessage(messages, cacheControl);

    expect(messages[0].content).toEqual([
      { type: 'text', text: 'See the image:' },
      {
        type: 'image_url',
        image_url: { url: 'https://example.com/x.png' },
        cache_control: cacheControl
      }
    ]);
  });

  it('does not mutate assistant messages with string content', () => {
    const messages: ChatMessage[] = [{ role: 'assistant', content: 'Hello!' }];

    applyCacheControlToLastMessage(messages, cacheControl);

    expect(messages[0]).toEqual({ role: 'assistant', content: 'Hello!' });
  });

  it('does not throw on an empty message list', () => {
    const messages: ChatMessage[] = [];
    expect(() =>
      applyCacheControlToLastMessage(messages, cacheControl)
    ).not.toThrow();
    expect(messages).toEqual([]);
  });
});
