import { constructCompletionPostRequest } from '@sap-ai-sdk/orchestration/internal.js';

import { AIMessageChunk } from '@langchain/core/messages';
import {
  START,
  END,
  MessagesAnnotation,
  StateGraph
} from '@langchain/langgraph';
import nock from 'nock';
import { z } from 'zod';

import {
  mockClientCredentialsGrantCall,
  mockDeploymentsList,
  mockInference,
  parseMockResponse,
  parseFileToString,
  aiCoreDestination
} from '../../../../test-util/mock-http.ts';
import { addNumbersTool } from '../../../../test-util/tools.ts';
import { OrchestrationClient } from './client.ts';

import type { OrchestrationErrorResponse } from '@sap-ai-sdk/orchestration';
import type { CompletionPostResponse } from '@sap-ai-sdk/orchestration/internal.js';

import type { LangChainOrchestrationModuleConfig } from './types.ts';
import type {
  HandleLLMNewTokenCallbackFields,
  NewTokenIndices
} from '@langchain/core/callbacks/base';
import type { ToolCall } from '@langchain/core/messages/tool';

describe('orchestration service client', () => {
  let mockResponse: CompletionPostResponse;
  let mockResponseInputFilterError: OrchestrationErrorResponse;
  let mockResponseStream: string;
  let mockResponseStreamToolCalls: string;
  const messages = [{ role: 'user' as const, content: 'Hello!' }];
  const config: LangChainOrchestrationModuleConfig = {
    promptTemplating: {
      model: {
        name: 'gpt-5.4-nano',
        params: {}
      }
    }
  };
  const endpoint = {
    url: 'inference/deployments/1234/v2/completion'
  };

  beforeAll(async () => {
    mockClientCredentialsGrantCall();
    mockDeploymentsList({ scenarioId: 'orchestration' }, { id: '1234' });
    mockResponse = await parseMockResponse<CompletionPostResponse>(
      'orchestration',
      'orchestration-chat-completion-success-response.json'
    );
    const inputFilterError = await parseMockResponse<
      OrchestrationErrorResponse['error']
    >('orchestration', 'orchestration-chat-completion-input-filter-error.json');
    mockResponseInputFilterError = { error: inputFilterError };
    mockResponseStream = await parseFileToString(
      'orchestration',
      'orchestration-chat-completion-stream-chunks.txt'
    );
    mockResponseStreamToolCalls = await parseFileToString(
      'orchestration',
      'orchestration-chat-completion-stream-tools-chunks.txt'
    );
  });

  afterEach(() => {
    nock.cleanAll();
  });

  function mockInferenceWithResilience(
    response: any,
    resilience: {
      retry?: number;
      delay?: number;
    },
    status: number = 200,
    isStream?: boolean
  ) {
    mockInference(
      {
        data: constructCompletionPostRequest(
          {
            ...config,
            promptTemplating: {
              ...config.promptTemplating,
              prompt: {
                template: messages
              }
            }
          },
          { messages: [] },
          isStream
        )
      },
      {
        data: response,
        status,
        ...(isStream && { headers: { 'content-type': 'text/event-stream' } })
      },
      endpoint,
      resilience
    );
  }

  describe('resilience', () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    it('returns successful response when maxRetries equals retry configuration', async () => {
      mockInferenceWithResilience(mockResponse, { retry: 2 });
      const client = new OrchestrationClient(config, {
        maxRetries: 2
      });
      expect(await client.invoke(messages)).toMatchSnapshot();
    }, 30000);

    it('throws error response when maxRetries is smaller than required retries', async () => {
      mockInferenceWithResilience(mockResponse, { retry: 2 });
      const client = new OrchestrationClient(config, {
        maxRetries: 1
      });
      await expect(client.invoke(messages)).rejects.toThrow(
        'Request failed with status code 500'
      );
    }, 30000);

    it('throws when delay exceeds timeout', async () => {
      vi.useFakeTimers();
      mockInferenceWithResilience(mockResponse, { delay: 5000 });
      const client = new OrchestrationClient(config, { maxRetries: 0 });
      const response = client.invoke(messages, { timeout: 1000 });
      await vi.advanceTimersByTimeAsync(1000);
      await expect(response).rejects.toThrow(
        expect.objectContaining({
          stack: expect.stringMatching(/Timeout/)
        })
      );
    });

    it('retries when delay exceeds timeout', async () => {
      vi.useFakeTimers();
      mockInferenceWithResilience(mockResponse, { delay: 5000 });
      const onFailedAttempt = vi.fn<() => void>();
      const client = new OrchestrationClient(config, {
        maxRetries: 1,
        onFailedAttempt
      });
      const response = client.invoke(messages, { timeout: 100 });
      await vi.advanceTimersByTimeAsync(100);
      await expect(response).rejects.toThrow(
        expect.objectContaining({
          stack: expect.stringMatching(/Timeout/)
        })
      );

      expect(onFailedAttempt).toHaveBeenCalledTimes(1);
    });

    it('throws immediately when input filter error occurs', async () => {
      mockInferenceWithResilience(
        mockResponseInputFilterError,
        { retry: 0 },
        400
      );
      const client = new OrchestrationClient(config, {
        maxRetries: 1000 // Retry forever unless input filter error
      });
      await expect(client.invoke(messages)).rejects.toThrow(
        'Request failed with status code 400'
      );
    }, 1000);

    const errorMetadata = { request_id: 'test-request-id', code: 400 };

    it.each([
      [
        'request body validation error',
        {
          ...errorMetadata,
          location: 'Request Body',
          message: 'Invalid request body.'
        }
      ],
      [
        'input parameter validation error list',
        [
          {
            ...errorMetadata,
            location: 'Input Parameters',
            message: 'Invalid input parameter.'
          }
        ]
      ],
      [
        'legacy input filter error',
        [
          {
            ...errorMetadata,
            location: 'Input Filter',
            message: 'Content filtered.'
          }
        ]
      ],
      [
        'unsupported model error among multiple errors',
        [
          {
            ...errorMetadata,
            location: 'Unknown Module',
            message: 'Unknown error.'
          },
          {
            location: 'LLM Module',
            ...errorMetadata,
            message:
              "Model name 'broken-model-name' is not supported. Model name must be one of: gpt-5, gpt-4o."
          }
        ]
      ]
    ])('throws immediately when %s occurs', async (_description, error) => {
      const response: OrchestrationErrorResponse = { error };
      mockInferenceWithResilience(response, { retry: 0 }, 400);
      const onFailedAttempt = vi.fn<() => void>();
      const client = new OrchestrationClient(config, {
        maxRetries: 1000,
        onFailedAttempt
      });

      await expect(client.invoke(messages)).rejects.toThrow(
        'Request failed with status code 400'
      );
      expect(onFailedAttempt).not.toHaveBeenCalled();
    });

    it('throws when delay exceeds timeout during streaming', async () => {
      vi.useFakeTimers();
      mockInferenceWithResilience(
        mockResponseStream,
        { delay: 5000 },
        200,
        true
      );

      const client = new OrchestrationClient(config, { maxRetries: 0 });
      const stream = client.stream(messages, { timeout: 100 });
      // Install rejection handler before advancing timers to avoid unhandled promise rejection
      // oxlint-disable-next-line vitest/valid-expect -- intentionally not awaited immediately; awaited after advancing timers
      const assertionPromise = expect(stream).rejects.toThrow(
        expect.objectContaining({
          stack: expect.stringMatching(/Timeout/)
        })
      );
      await vi.advanceTimersByTimeAsync(100);
      await assertionPromise;
    });

    it('returns successful response when timeout is bigger than delay', async () => {
      mockInferenceWithResilience(mockResponse, { delay: 50 });
      const client = new OrchestrationClient(config);
      const response = await client.invoke(messages, { timeout: 5000 });
      expect(response).toMatchSnapshot();
    });

    it('throws immediately when input filter error occurs', async () => {
      mockInferenceWithResilience(
        mockResponseInputFilterError,
        { retry: 0 },
        400
      );
      const client = new OrchestrationClient(config, {
        maxRetries: 1000 // Retry forever unless input filter error
      });
      await expect(client.invoke(messages)).rejects.toThrow(
        'Request failed with status code 400'
      );
    }, 1000);

    it('throws when delay exceeds timeout using streaming', async () => {
      vi.useFakeTimers();
      mockInferenceWithResilience(
        mockResponseStream,
        { delay: 5000 },
        200,
        true
      );
      const client = new OrchestrationClient(config, { maxRetries: 0 });
      const stream = client.stream('Hello!', { timeout: 1000 });
      await vi.advanceTimersByTimeAsync(1000);
      await expect(stream).rejects.toThrow('aborted');
    });
  });

  describe('bindTools', () => {
    let client: OrchestrationClient;
    const toolResponse = {
      data: {
        final_result: {
          choices: [
            {
              message: {
                role: 'assistant',
                content: null,
                tool_calls: [
                  {
                    id: '1',
                    type: 'function',
                    function: {
                      name: 'add',
                      arguments: '{ "a": 1, "b": 2 }'
                    }
                  }
                ]
              },
              index: 0
            }
          ]
        }
      }
    };

    beforeEach(() => {
      client = new OrchestrationClient(config, { maxRetries: 0 });
    });

    it('should bind a tool with strict set to true if defined in kwargs', async () => {
      const scope = mockInference(
        body => {
          expect(body).toEqual({
            config: {
              modules: {
                prompt_templating: {
                  model: {
                    name: 'gpt-5.4-nano',
                    params: {}
                  },
                  prompt: {
                    tools: [
                      {
                        type: 'function',
                        function: {
                          ...addNumbersTool.function,
                          strict: true
                        }
                      }
                    ],
                    template: [{ role: 'user', content: 'What is 1 + 2?' }]
                  }
                }
              }
            }
          });
          return true;
        },
        toolResponse,
        endpoint
      );
      await client
        .bindTools([addNumbersTool], { strict: true })
        .invoke('What is 1 + 2?');
      expect(scope.isDone()).toBe(true);
    });

    it('should bind a tool with strict set to false if defined in kwargs', async () => {
      const scope = mockInference(
        body => {
          expect(body).toEqual({
            config: {
              modules: {
                prompt_templating: {
                  model: {
                    name: 'gpt-5.4-nano',
                    params: {}
                  },
                  prompt: {
                    tools: [
                      {
                        type: 'function',
                        function: {
                          ...addNumbersTool.function,
                          strict: false
                        }
                      }
                    ],
                    template: [{ role: 'user', content: 'What is 1 + 2?' }]
                  }
                }
              }
            }
          });
          return true;
        },
        toolResponse,
        endpoint
      );
      await client
        .bindTools([addNumbersTool], { strict: false })
        .invoke('What is 1 + 2?');
      expect(scope.isDone()).toBe(true);
    });

    it('should bind a tool with undefined strict if not defined in kwargs', async () => {
      const scope = mockInference(
        body => {
          expect(body).toEqual({
            config: {
              modules: {
                prompt_templating: {
                  model: {
                    name: 'gpt-5.4-nano',
                    params: {}
                  },
                  prompt: {
                    tools: [
                      {
                        type: 'function',
                        function: {
                          ...addNumbersTool.function,
                          strict: undefined
                        }
                      }
                    ],
                    template: [{ role: 'user', content: 'What is 1 + 2?' }]
                  }
                }
              }
            }
          });
          return true;
        },
        toolResponse,
        endpoint
      );
      await client.bindTools([addNumbersTool]).invoke('What is 1 + 2?');
      expect(scope.isDone()).toBe(true);
    });

    it('should not accumulate duplicate tools on repeated invocations (issue #1898)', async () => {
      const configWithPrompt: LangChainOrchestrationModuleConfig = {
        promptTemplating: {
          model: {
            name: 'gpt-5.4-nano',
            params: {}
          },
          prompt: {
            template: [{ role: 'user', content: 'What is 1 + 2?' }]
          }
        }
      };

      const clientWithPrompt = new OrchestrationClient(configWithPrompt, {
        maxRetries: 0
      });

      const capturedToolCounts: number[] = [];

      nock(aiCoreDestination.url)
        .post(/.*/, body => {
          const tools = body?.config?.modules?.prompt_templating?.prompt?.tools;
          capturedToolCounts.push(tools?.length ?? 0);
          return true;
        })
        .times(2)
        .reply(200, toolResponse.data);

      const boundClient = clientWithPrompt.bindTools([addNumbersTool]);
      await boundClient.invoke('What is 1 + 2?');
      await boundClient.invoke('What is 1 + 2?');

      expect(capturedToolCounts).toHaveLength(2);
      expect(capturedToolCounts[0]).toBe(1);
      expect(capturedToolCounts[1]).toBe(1);
    });
  });

  describe('streaming', () => {
    it('supports streaming responses', async () => {
      mockInference(
        {
          data: constructCompletionPostRequest(
            {
              ...config,
              promptTemplating: {
                ...config.promptTemplating,
                prompt: {
                  template: messages
                }
              }
            },
            { messages: [] },
            true
          )
        },
        {
          data: mockResponseStream,
          status: 200,
          headers: { 'content-type': 'text/event-stream' }
        },
        endpoint
      );

      const client = new OrchestrationClient(config);
      const stream = await client.stream('Hello!');
      let finalOutput: AIMessageChunk | undefined;

      for await (const chunk of stream) {
        finalOutput = finalOutput ? finalOutput.concat(chunk) : chunk;
      }
      expect(finalOutput).toMatchSnapshot();
    });

    it('uses plain chunks and attaches deduplicated intermediate metadata only once', async () => {
      const failure = {
        request_id: 'failed-request',
        code: 500,
        message: 'Fallback attempt failed',
        location: 'LLM Module'
      };
      const repeatedFailures = mockResponseStream.replace(
        /data: (\{[^\n]+\})/g,
        (_line, data: string) =>
          `data: ${JSON.stringify({
            ...JSON.parse(data),
            intermediate_failures: [failure]
          })}`
      );
      mockInference(
        {
          data: constructCompletionPostRequest(
            {
              ...config,
              promptTemplating: {
                ...config.promptTemplating,
                prompt: { template: messages }
              }
            },
            { messages: [] },
            true
          )
        },
        { data: repeatedFailures, status: 200 },
        endpoint
      );
      const handleLLMNewToken =
        vi.fn<
          (
            token: string,
            idx: NewTokenIndices,
            runId: string,
            parentRunId?: string,
            tags?: string[],
            fields?: HandleLLMNewTokenCallbackFields
          ) => void
        >();
      const stream = await new OrchestrationClient(config, {
        // oxlint-disable-next-line typescript/no-unsafe-class-instance-assignment -- LangChain accepts plain callback-method objects and wraps them internally.
        callbacks: [{ handleLLMNewToken }]
      }).stream('Hello!');
      const chunks: AIMessageChunk[] = [];
      for await (const chunk of stream) {
        expect(chunk.constructor).toBe(AIMessageChunk);
        chunks.push(chunk);
      }
      const merged = chunks.reduce((previous, chunk) => previous.concat(chunk));

      expect(merged.additional_kwargs.intermediate_failures).toEqual([failure]);
      expect(merged.additional_kwargs.intermediate_results).toMatchObject({
        llm: {
          model: 'gpt-4o-2024-08-06',
          choices: [{ index: 0, message: { role: 'assistant' } }]
        }
      });
      expect(
        chunks.filter(chunk => chunk.additional_kwargs.intermediate_results)
      ).toHaveLength(1);
      expect(
        chunks.filter(chunk => chunk.additional_kwargs.intermediate_failures)
      ).toHaveLength(1);
      expect(chunks.at(-1)?.content).toBe('');
      expect(handleLLMNewToken).toHaveBeenCalledTimes(chunks.length);
      const lastCallbackChunk = handleLLMNewToken.mock.calls.at(-1)?.[5]?.chunk;
      const lastCallbackMessage =
        lastCallbackChunk && 'message' in lastCallbackChunk
          ? lastCallbackChunk.message
          : undefined;
      expect(
        lastCallbackMessage?.additional_kwargs.intermediate_failures
      ).toEqual([failure]);
      expect(
        lastCallbackMessage?.additional_kwargs.intermediate_results
      ).toMatchObject({
        llm: { model: 'gpt-4o-2024-08-06' }
      });
    });

    it('preserves latest-nonempty reasoning signature across streaming chunks', async () => {
      const sseChunks = [
        {
          request_id: 'req-reasoning',
          final_result: {
            id: 'chatcmpl-1',
            object: 'chat.completion.chunk',
            created: 1752575616,
            model: 'gpt-5.4-nano',
            choices: [
              {
                index: 0,
                delta: {
                  content: '',
                  reasoning_content: [
                    { content: 'Step 1. ', signature: 'firstSig==' }
                  ]
                }
              }
            ]
          }
        },
        {
          request_id: 'req-reasoning',
          final_result: {
            id: 'chatcmpl-1',
            object: 'chat.completion.chunk',
            created: 1752575616,
            model: 'gpt-5.4-nano',
            choices: [
              {
                index: 0,
                delta: {
                  content: 'Answer',
                  reasoning_content: [
                    { content: 'Step 2.', signature: 'completeSig==' }
                  ]
                },
                finish_reason: 'stop'
              }
            ]
          }
        }
      ]
        .map(chunk => `data: ${JSON.stringify(chunk)}\n\n`)
        .join('')
        .concat('data: [DONE]\n\n');

      mockInference(
        {
          data: constructCompletionPostRequest(
            {
              ...config,
              promptTemplating: {
                ...config.promptTemplating,
                prompt: { template: messages }
              }
            },
            { messages: [] },
            true
          )
        },
        { data: sseChunks, status: 200 },
        endpoint
      );

      const stream = await new OrchestrationClient(config).stream('Hello!');
      const chunks: AIMessageChunk[] = [];
      for await (const chunk of stream) {
        chunks.push(chunk);
      }
      const merged = chunks.reduce((previous, chunk) => previous.concat(chunk));

      expect(merged.content).toBe('Answer');
      expect(merged.additional_kwargs.reasoning_content).toEqual([
        { index: 0, content: 'Step 1. Step 2.', signature: 'completeSig==' }
      ]);
    });

    it('supports auto-streaming responses', async () => {
      mockInference(
        {
          data: constructCompletionPostRequest(
            {
              ...config,
              promptTemplating: {
                ...config.promptTemplating,
                prompt: {
                  template: messages
                }
              }
            },
            { messages: [] },
            true
          )
        },
        {
          data: mockResponseStream,
          status: 200,
          headers: { 'content-type': 'text/event-stream' }
        },
        endpoint
      );

      const streamSpy = vi.spyOn(
        OrchestrationClient.prototype,
        '_streamResponseChunks'
      );

      const client = new OrchestrationClient(config, {
        streaming: true
      });
      expect(client.streaming).toBe(true);

      const finalOutput = await client.invoke([
        { role: 'user', content: 'Hello!' }
      ]);

      expect(finalOutput).toMatchSnapshot();
      expect(streamSpy).toHaveBeenCalled();
    });

    it('has langchain handle disabling streaming via disableStreaming flag in stream', async () => {
      mockInference(
        {
          data: constructCompletionPostRequest(
            {
              ...config,
              promptTemplating: {
                ...config.promptTemplating,
                prompt: {
                  template: messages
                }
              }
            },
            { messages: [] },
            false
          )
        },
        {
          data: mockResponse,
          status: 200
        },
        endpoint
      );

      const streamSpy = vi.spyOn(
        OrchestrationClient.prototype,
        '_streamResponseChunks'
      );

      const client = new OrchestrationClient(config, {
        streaming: true,
        disableStreaming: true
      });
      expect(client.streaming).toBe(false);
      expect(client.disableStreaming).toBe(true);

      const stream = await client.stream('Hello!');
      // Non-streaming response, so only one chunk expected
      const firstChunk = await stream.next();
      expect(firstChunk.value).toBeDefined();
      expect(firstChunk.done).toBe(false);
      // Verify that no further chunks are present
      const trailingChunk = await stream.next();
      expect(trailingChunk.done).toBe(true);
      expect(streamSpy).not.toHaveBeenCalled();
    });

    it('should handle streaming and disabling streaming flags as expected', async () => {
      let testClient = new OrchestrationClient(config, {
        streaming: true,
        disableStreaming: true
      });

      // streaming should be disabled due to disableStreaming being true
      expect(testClient.streaming).toBe(false);
      expect(testClient.disableStreaming).toBe(true);

      testClient = new OrchestrationClient(config, {
        streaming: false
      });

      // streaming should be disabled
      expect(testClient.streaming).toBe(false);
      expect(testClient.disableStreaming).toBe(true);

      testClient = new OrchestrationClient(config, {
        streaming: true
      });

      // auto-streaming should be enabled
      expect(testClient.streaming).toBe(true);
      expect(testClient.disableStreaming).toBe(false);

      testClient = new OrchestrationClient(config);
      // auto-streaming and disableStreaming should be disabled by default
      expect(testClient.streaming).toBe(false);
      expect(testClient.disableStreaming).toBe(false);
    });

    it('streams and aborts with a signal', async () => {
      mockInference(
        {
          data: constructCompletionPostRequest(
            {
              ...config,
              promptTemplating: {
                ...config.promptTemplating,
                prompt: {
                  template: messages
                }
              }
            },
            { messages: [] },
            true
          )
        },
        {
          data: mockResponseStream,
          status: 200,
          headers: { 'content-type': 'text/event-stream' }
        },
        endpoint
      );
      const client = new OrchestrationClient(config);
      const controller = new AbortController();
      const { signal } = controller;
      const stream = await client.stream('Hello!', { signal });
      const streamFunction = async () => {
        for await (const _ of stream) {
          controller.abort();
        }
      };

      await expect(streamFunction()).rejects.toThrow('aborted');
    }, 1000);

    it('streams with a callback', async () => {
      mockInference(
        {
          data: constructCompletionPostRequest(
            {
              ...config,
              promptTemplating: {
                ...config.promptTemplating,
                prompt: {
                  template: messages
                }
              }
            },
            { messages: [] },
            true
          )
        },
        {
          data: mockResponseStream,
          status: 200,
          headers: { 'content-type': 'text/event-stream' }
        },
        endpoint
      );
      let tokenCount = 0;
      const callbackHandler = {
        handleLLMNewToken: vi
          .fn<
            (token: string, idx: { prompt: number; completion: number }) => void
          >()
          .mockImplementation(() => {
            tokenCount += 1;
          })
      };
      const client = new OrchestrationClient(config, {
        // oxlint-disable-next-line typescript/no-unsafe-class-instance-assignment -- LangChain accepts plain callback-method objects and wraps them internally.
        callbacks: [callbackHandler]
      });
      const stream = await client.stream('Hello!');
      const chunks: AIMessageChunk[] = [];

      for await (const chunk of stream) {
        chunks.push(chunk);
        break;
      }
      expect(callbackHandler.handleLLMNewToken).toHaveBeenCalled();
      const firstCallArgs = callbackHandler.handleLLMNewToken.mock.calls[0];
      // First chunk content is empty
      expect(firstCallArgs[0]).toEqual('');
      // Second argument should be the token indices
      expect(firstCallArgs[1]).toEqual({ prompt: 0, completion: 0 });
      expect(tokenCount).toBeGreaterThan(0);
    });

    it('supports streaming responses with tool calls', async () => {
      mockInference(
        {
          data: constructCompletionPostRequest(
            {
              ...config,
              promptTemplating: {
                ...config.promptTemplating,
                prompt: {
                  template: messages
                }
              }
            },
            { messages: [] },
            true
          )
        },
        {
          data: mockResponseStreamToolCalls,
          status: 200,
          headers: { 'content-type': 'text/event-stream' }
        },
        endpoint
      );

      const client = new OrchestrationClient(config);
      const stream = await client.stream('Hello!');

      let finalOutput: AIMessageChunk | undefined;
      for await (const chunk of stream) {
        finalOutput = finalOutput ? finalOutput.concat(chunk) : chunk;
      }
      const completeToolCall: ToolCall = finalOutput!.tool_calls![0];
      expect(completeToolCall.name).toEqual('add');
      expect(completeToolCall.args).toEqual({
        a: 2,
        b: 3
      });
      expect(finalOutput).toMatchSnapshot();
    });
  });

  it('streams when invoked in a streaming langgraph', async () => {
    mockInference(
      {
        data: constructCompletionPostRequest(
          {
            ...config,
            promptTemplating: {
              ...config.promptTemplating,
              prompt: {
                template: messages
              }
            }
          },
          { messages: [] },
          true
        )
      },
      {
        data: mockResponseStream,
        status: 200,
        headers: { 'content-type': 'text/event-stream' }
      },
      endpoint
    );
    const streamSpy = vi.spyOn(
      OrchestrationClient.prototype,
      '_streamResponseChunks'
    );

    const llm = new OrchestrationClient(config);

    // Define the function that calls the model
    const callModel = async (state: typeof MessagesAnnotation.State) => {
      const response = await llm.invoke(state.messages);
      // Update message history with response:
      return { messages: response };
    };

    // Define a new graph
    const workflow = new StateGraph(MessagesAnnotation)
      // Define the (single) node in the graph
      .addNode('model', callModel)
      .addEdge(START, 'model')
      .addEdge('model', END);

    const app = workflow.compile();
    const stream = await app.stream(
      {
        messages
      },
      // langgraph will only enable streaming in a more granular streaming mode than the default (values)
      // messages: Streams 2-tuples (LLM token, metadata) from any graph nodes where an LLM is invoked.
      // Stream modes: https://docs.langchain.com/oss/javascript/langgraph/streaming#supported-stream-modes
      { streamMode: 'messages' as const }
    );

    for await (const _ of stream) {
      // Empty
    }

    expect(streamSpy).toHaveBeenCalled();
  });

  describe('module fallback configs', () => {
    it('supports invoke with module fallback configuration list', async () => {
      const primaryConfig: LangChainOrchestrationModuleConfig = {
        promptTemplating: {
          model: {
            name: 'gpt-5.4',
            params: {}
          }
        }
      };
      const fallbackConfig: LangChainOrchestrationModuleConfig = {
        promptTemplating: {
          model: {
            name: 'gpt-5.4-nano',
            params: {}
          }
        }
      };

      mockInference(
        {
          data: constructCompletionPostRequest(
            [
              {
                ...primaryConfig,
                promptTemplating: {
                  ...primaryConfig.promptTemplating,
                  prompt: {
                    template: messages
                  }
                }
              },
              {
                ...fallbackConfig,
                promptTemplating: {
                  ...fallbackConfig.promptTemplating,
                  prompt: {
                    template: messages
                  }
                }
              }
            ],
            { messages: [] }
          )
        },
        {
          data: mockResponse,
          status: 200
        },
        endpoint
      );

      const client = new OrchestrationClient([primaryConfig, fallbackConfig]);
      const response = await client.invoke(messages);

      expect(response.content).toContain('Hello');
    });

    it('supports stream with module fallback configuration list', async () => {
      const primaryConfig: LangChainOrchestrationModuleConfig = {
        promptTemplating: {
          model: {
            name: 'gpt-5.4',
            params: {}
          }
        }
      };
      const fallbackConfig: LangChainOrchestrationModuleConfig = {
        promptTemplating: {
          model: {
            name: 'gpt-5.4-nano',
            params: {}
          }
        }
      };

      mockInference(
        {
          data: constructCompletionPostRequest(
            [
              {
                ...primaryConfig,
                promptTemplating: {
                  ...primaryConfig.promptTemplating,
                  prompt: {
                    template: messages
                  }
                }
              },
              {
                ...fallbackConfig,
                promptTemplating: {
                  ...fallbackConfig.promptTemplating,
                  prompt: {
                    template: messages
                  }
                }
              }
            ],
            { messages: [] },
            true
          )
        },
        {
          data: mockResponseStream,
          status: 200,
          headers: { 'content-type': 'text/event-stream' }
        },
        endpoint
      );

      const client = new OrchestrationClient([primaryConfig, fallbackConfig]);
      const stream = await client.stream('Hello!');

      let finalOutput: AIMessageChunk | undefined;
      for await (const chunk of stream) {
        finalOutput = finalOutput ? finalOutput.concat(chunk) : chunk;
      }

      expect(finalOutput).toBeDefined();
      expect(finalOutput?.content).toBeDefined();
    });

    it('applies invoke stop options to each fallback module config', async () => {
      const primaryConfig: LangChainOrchestrationModuleConfig = {
        promptTemplating: {
          model: {
            name: 'gpt-5.4',
            params: {
              stop: ['PRIMARY_STOP']
            }
          }
        }
      };
      const fallbackConfig: LangChainOrchestrationModuleConfig = {
        promptTemplating: {
          model: {
            name: 'gpt-5.4-nano',
            params: {
              stop: ['FALLBACK_STOP']
            }
          }
        }
      };

      mockInference(
        {
          data: constructCompletionPostRequest(
            [
              {
                ...primaryConfig,
                promptTemplating: {
                  ...primaryConfig.promptTemplating,
                  model: {
                    ...primaryConfig.promptTemplating.model,
                    params: {
                      ...primaryConfig.promptTemplating.model.params,
                      stop: ['PRIMARY_STOP', 'END']
                    }
                  },
                  prompt: {
                    template: messages
                  }
                }
              },
              {
                ...fallbackConfig,
                promptTemplating: {
                  ...fallbackConfig.promptTemplating,
                  model: {
                    ...fallbackConfig.promptTemplating.model,
                    params: {
                      ...fallbackConfig.promptTemplating.model.params,
                      stop: ['FALLBACK_STOP', 'END']
                    }
                  },
                  prompt: {
                    template: messages
                  }
                }
              }
            ],
            { messages: [] }
          )
        },
        {
          data: mockResponse,
          status: 200
        },
        endpoint
      );

      const client = new OrchestrationClient([primaryConfig, fallbackConfig]);
      const response = await client.invoke(messages, {
        stop: ['END']
      });

      expect(response.content).toContain('Hello');
    });
  });

  describe('withStructuredOutput', () => {
    const jokeSchema = z.object({
      setup: z.string().describe('The setup of the joke'),
      punchline: z.string().describe('The punchline of the joke')
    });

    const translationSchema = z.object({
      language: z.string().describe('Target language'),
      translation: z.string().describe('Translated text')
    });

    it('should create response_format config with jsonSchema by default', () => {
      const llm = new OrchestrationClient(config);
      const spy = vi.spyOn(llm, 'withConfig');

      llm.withStructuredOutput(jokeSchema, { name: 'joke', strict: true });

      expect(spy).toHaveBeenCalledWith(
        expect.objectContaining({
          responseFormat: {
            type: 'json_schema',
            json_schema: {
              name: 'joke',
              description: undefined,
              schema: expect.objectContaining({
                type: 'object',
                properties: expect.objectContaining({
                  setup: expect.any(Object),
                  punchline: expect.any(Object)
                })
              }),
              strict: true
            }
          }
        })
      );
    });

    it('should work with plain JSON schema', () => {
      const llm = new OrchestrationClient(config);
      const spy = vi.spyOn(llm, 'withConfig');

      const plainSchema = {
        type: 'object',
        properties: {
          name: { type: 'string' },
          age: { type: 'number' }
        },
        required: ['name', 'age']
      };

      llm.withStructuredOutput(plainSchema, { name: 'person' });

      expect(spy).toHaveBeenCalledWith(
        expect.objectContaining({
          responseFormat: {
            type: 'json_schema',
            json_schema: {
              name: 'person',
              description: undefined,
              schema: plainSchema
            }
          }
        })
      );
    });

    it('should use default name "extract" when not provided', () => {
      const llm = new OrchestrationClient(config);
      const spy = vi.spyOn(llm, 'withConfig');

      llm.withStructuredOutput(jokeSchema);

      expect(spy).toHaveBeenCalledWith(
        expect.objectContaining({
          responseFormat: expect.objectContaining({
            json_schema: expect.objectContaining({
              name: 'extract'
            })
          })
        })
      );
    });

    it('should throw error when using withStructuredOutput with TemplateRef', async () => {
      const configWithRef: LangChainOrchestrationModuleConfig = {
        promptTemplating: {
          model: {
            name: 'gpt-5.4-nano',
            params: {}
          },
          prompt: {
            template_ref: {
              name: 'my-template',
              version: '1',
              scenario: 'translation'
            }
          }
        }
      };

      const llm = new OrchestrationClient(configWithRef);
      const structured = llm.withStructuredOutput(translationSchema);

      // The error should be thrown during invoke when mergeOrchestrationConfig is called
      await expect(structured.invoke('Test message')).rejects.toThrow(
        'Cannot use withStructuredOutput with TemplateRef'
      );
    });

    it('should parse structured output correctly', async () => {
      const mockStructuredResponse: CompletionPostResponse = {
        ...mockResponse,
        final_result: {
          ...mockResponse.final_result,
          choices: [
            {
              index: 0,
              message: {
                role: 'assistant',
                content:
                  '{"setup":"Why did the chicken cross the road?","punchline":"To get to the other side!"}'
              },
              finish_reason: 'stop'
            }
          ]
        }
      };

      mockInference(
        // match any body — this test verifies the response parsing, not the request shape
        (_body: any) => true,
        { data: mockStructuredResponse, status: 200 },
        endpoint
      );

      const llm = new OrchestrationClient(config);
      const structured = llm.withStructuredOutput(jokeSchema);
      const result = await structured.invoke('Tell me a joke');

      expect(result).toEqual({
        setup: 'Why did the chicken cross the road?',
        punchline: 'To get to the other side!'
      });
    });

    it('should handle includeRaw option', async () => {
      const mockStructuredResponse: CompletionPostResponse = {
        ...mockResponse,
        final_result: {
          ...mockResponse.final_result,
          choices: [
            {
              index: 0,
              message: {
                role: 'assistant',
                content: '{"language":"German","translation":"Apfel"}'
              },
              finish_reason: 'stop'
            }
          ]
        }
      };

      mockInference(
        // match any body — this test verifies the response parsing, not the request shape
        (_body: any) => true,
        { data: mockStructuredResponse, status: 200 },
        endpoint
      );

      const llm = new OrchestrationClient(config);
      const structured = llm.withStructuredOutput(translationSchema, {
        includeRaw: true
      });
      const result = await structured.invoke("What's 'Apple' in German?");

      expect(result).toHaveProperty('raw');
      expect(result).toHaveProperty('parsed');
      expect(result.parsed).toEqual({
        language: 'German',
        translation: 'Apfel'
      });
    });

    it('should merge response_format with existing config', async () => {
      const configWithTemplate: LangChainOrchestrationModuleConfig = {
        promptTemplating: {
          model: {
            name: 'gpt-5.4-nano',
            params: {}
          },
          prompt: {
            template: messages
          }
        }
      };

      const llm = new OrchestrationClient(configWithTemplate);

      const mockStructuredResponse: CompletionPostResponse = {
        ...mockResponse,
        final_result: {
          ...mockResponse.final_result,
          choices: [
            {
              index: 0,
              message: {
                role: 'assistant',
                content: '{"language":"German","translation":"Apfel"}'
              },
              finish_reason: 'stop'
            }
          ]
        }
      };

      mockInference(
        (body: any) => {
          expect(
            body.config.modules.prompt_templating.prompt.response_format
          ).toBeDefined();
          expect(
            body.config.modules.prompt_templating.prompt.response_format.type
          ).toBe('json_schema');
          return true;
        },
        { data: mockStructuredResponse, status: 200 },
        endpoint
      );

      const structured = llm.withStructuredOutput(translationSchema, {
        strict: true
      });
      await structured.invoke("What's 'Apple' in German?");
    });

    it('should use `jsonMode` method if specified', async () => {
      const llm = new OrchestrationClient(config);
      const spy = vi.spyOn(llm, 'withConfig');

      llm.withStructuredOutput(jokeSchema, { method: 'jsonMode' });

      expect(spy).toHaveBeenCalledWith(
        expect.objectContaining({
          responseFormat: {
            type: 'json_object'
          }
        })
      );
    });

    it('should throw error if strict is used with `jsonMode`', () => {
      const llm = new OrchestrationClient(config);

      expect(() => {
        llm.withStructuredOutput(jokeSchema, {
          name: 'joke',
          strict: true,
          method: 'jsonMode'
        });
      }).toThrow(
        'The "strict" option is not supported with the "jsonMode" structured output method'
      );
    });

    it('should use `functionCalling` method if specified', async () => {
      const llm = new OrchestrationClient(config);
      const spy = vi.spyOn(llm, 'withConfig');

      llm.withStructuredOutput(jokeSchema, { method: 'functionCalling' });

      expect(spy).toHaveBeenCalledWith(
        expect.objectContaining({
          tools: [
            {
              type: 'function' as const,
              function: {
                name: 'extract',
                description: undefined,
                parameters: expect.objectContaining({
                  type: 'object',
                  properties: expect.objectContaining({
                    setup: expect.any(Object),
                    punchline: expect.any(Object)
                  })
                })
              }
            }
          ]
        })
      );
    });

    it('should use `functionCalling` with plain JSON schema', async () => {
      const llm = new OrchestrationClient(config);
      const spy = vi.spyOn(llm, 'withConfig');

      const plainJsonSchema = {
        name: 'joke',
        description: 'Joke to tell user.',
        parameters: {
          type: 'object' as const,
          properties: {
            setup: {
              type: 'string' as const,
              description: 'The setup for the joke'
            },
            punchline: {
              type: 'string' as const,
              description: "The joke's punchline"
            }
          },
          required: ['setup', 'punchline']
        }
      };

      llm.withStructuredOutput(plainJsonSchema.parameters, {
        name: plainJsonSchema.name,
        method: 'functionCalling'
      });

      expect(spy).toHaveBeenCalledWith(
        expect.objectContaining({
          tools: [
            {
              type: 'function' as const,
              function: expect.objectContaining({
                name: 'joke',
                parameters: plainJsonSchema.parameters
              })
            }
          ]
        })
      );
    });

    describe('with content filtering', () => {
      it('should throw immediately when input filter error occurs with jsonSchema method', async () => {
        // Mock should only be called once - no retries on input filter error
        mockInference(
          (body: any) =>
            // Verify it has json_schema response_format
            body.config.modules.prompt_templating.prompt?.response_format
              ?.type === 'json_schema',
          {
            data: mockResponseInputFilterError,
            status: 400
          },
          endpoint
        ); // Verify it's only called once despite high maxRetries

        const llm = new OrchestrationClient(config, {
          maxRetries: 1000 // Should not retry on input filtering errors
        });
        const structured = llm.withStructuredOutput(jokeSchema, {
          method: 'jsonSchema'
        });

        await expect(structured.invoke('Tell me a joke')).rejects.toThrow(
          'Request failed with status code 400'
        );
      }, 1000);

      it('should throw immediately when input filter error occurs with functionCalling method', async () => {
        mockInference(
          (body: any) =>
            // Verify it has tools configured
            Array.isArray(
              body.config.modules.prompt_templating.prompt?.tools
            ) && body.config.modules.prompt_templating.prompt.tools.length > 0,
          {
            data: mockResponseInputFilterError,
            status: 400
          },
          endpoint
        );

        const llm = new OrchestrationClient(config, {
          maxRetries: 1000
        });
        const structured = llm.withStructuredOutput(jokeSchema, {
          method: 'functionCalling'
        });

        await expect(structured.invoke('Tell me a joke')).rejects.toThrow(
          'Request failed with status code 400'
        );
      }, 1000);

      it('should throw immediately when input filter error occurs with jsonMode method', async () => {
        mockInference(
          (body: any) =>
            // Verify it has json_object response_format
            body.config.modules.prompt_templating.prompt?.response_format
              ?.type === 'json_object',
          {
            data: mockResponseInputFilterError,
            status: 400
          },
          endpoint
        );

        const llm = new OrchestrationClient(config, {
          maxRetries: 1000
        });
        const structured = llm.withStructuredOutput(jokeSchema, {
          method: 'jsonMode'
        });

        await expect(structured.invoke('Tell me a joke')).rejects.toThrow(
          'Request failed with status code 400'
        );
      }, 1000);

      it('should return null parsed value with includeRaw when parsing fails (simulating partial filtered output)', async () => {
        const mockInvalidJsonResponse: CompletionPostResponse = {
          ...mockResponse,
          final_result: {
            ...mockResponse.final_result,
            choices: [
              {
                index: 0,
                message: {
                  role: 'assistant',
                  content: 'Invalid JSON that cannot be parsed'
                },
                finish_reason: 'stop'
              }
            ]
          }
        };

        mockInference(
          // match any body — this test verifies the fallback parsing behavior, not the request shape
          (_body: any) => true,
          { data: mockInvalidJsonResponse, status: 200 },
          endpoint
        );

        const llm = new OrchestrationClient(config);
        const structured = llm.withStructuredOutput(jokeSchema, {
          includeRaw: true
        });
        const result = await structured.invoke('Tell me a joke');

        expect(result).toHaveProperty('raw');
        expect(result).toHaveProperty('parsed');
        expect(result.parsed).toBeNull(); // Parser fallback should return null
      });
    });
  });

  describe('cache_control', () => {
    // `messageIdx` is passed in (rather than computed as `length - 1`) so the
    // assertion would fail if the implementation pinned the breakpoint to a
    // different message than the last one.
    // oxlint-disable-next-line unicorn/consistent-function-scoping -- Keep this assertion helper next to the cache-control tests.
    function assertCacheControlAt(
      messageIdx: number,
      expectedContent: string,
      expectedCacheControl: { type: string; ttl?: string }
    ): (body: any) => boolean {
      return (body: any): boolean => {
        const template =
          body?.config?.modules?.prompt_templating?.prompt?.template;
        expect(Array.isArray(template)).toBe(true);
        expect(template.length).toBeGreaterThan(messageIdx);

        const target = template[messageIdx];
        expect(target).toMatchObject({
          role: 'user',
          content: [
            {
              type: 'text',
              text: expectedContent,
              cache_control: expectedCacheControl
            }
          ]
        });
        expect(target.content).toHaveLength(1);

        const otherMessagesHaveBreakpoint = template.some(
          (msg: any, idx: number) =>
            idx !== messageIdx && JSON.stringify(msg).includes('cache_control')
        );
        expect(otherMessagesHaveBreakpoint).toBe(false);

        return true;
      };
    }

    it('applies the cache_control breakpoint to the last user message in non-streaming requests', async () => {
      const scope = mockInference(
        {
          data: assertCacheControlAt(0, 'Hello!', {
            type: 'ephemeral',
            ttl: '5m'
          })
        },
        { data: mockResponse, status: 200 },
        endpoint
      );

      const client = new OrchestrationClient(config, { maxRetries: 0 });
      const response = await client.invoke(messages, {
        cache_control: { type: 'ephemeral', ttl: '5m' }
      });
      expect(response.content).toBeDefined();
      expect(scope.isDone()).toBe(true);
    });

    it('omits cache_control from the request body when the option is not set', async () => {
      const scope = mockInference(
        {
          data: (body: any) => {
            const template =
              body?.config?.modules?.prompt_templating?.prompt?.template;
            expect(Array.isArray(template)).toBe(true);
            expect(JSON.stringify(template)).not.toContain('cache_control');
            return true;
          }
        },
        { data: mockResponse, status: 200 },
        endpoint
      );

      const client = new OrchestrationClient(config, { maxRetries: 0 });
      await client.invoke(messages);
      expect(scope.isDone()).toBe(true);
    });

    it('moves the cache_control breakpoint to the new last message across successive invocations', async () => {
      // Turn 1: single user message — breakpoint at index 0.
      const scope1 = mockInference(
        {
          data: assertCacheControlAt(0, 'Hello!', {
            type: 'ephemeral',
            ttl: '5m'
          })
        },
        { data: mockResponse, status: 200 },
        endpoint
      );
      // Turn 2: three messages — breakpoint advances to index 2.
      const scope2 = mockInference(
        {
          data: assertCacheControlAt(2, 'Follow-up.', {
            type: 'ephemeral',
            ttl: '5m'
          })
        },
        { data: mockResponse, status: 200 },
        endpoint
      );

      const client = new OrchestrationClient(config, { maxRetries: 0 });
      const callOptions = {
        cache_control: { type: 'ephemeral' as const, ttl: '5m' as const }
      };

      await client.invoke(messages, callOptions);
      await client.invoke(
        [
          { role: 'user' as const, content: 'Hello!' },
          { role: 'assistant' as const, content: 'Hi there.' },
          { role: 'user' as const, content: 'Follow-up.' }
        ],
        callOptions
      );
      expect(scope1.isDone()).toBe(true);
      expect(scope2.isDone()).toBe(true);
    });

    it('honors a 1h ttl in the cache_control breakpoint', async () => {
      const scope = mockInference(
        {
          data: assertCacheControlAt(0, 'Hello!', {
            type: 'ephemeral',
            ttl: '1h'
          })
        },
        { data: mockResponse, status: 200 },
        endpoint
      );

      const client = new OrchestrationClient(config, { maxRetries: 0 });
      await client.invoke(messages, {
        cache_control: { type: 'ephemeral', ttl: '1h' }
      });
      expect(scope.isDone()).toBe(true);
    });

    it('applies the cache_control breakpoint on the streaming path', async () => {
      const scope = mockInference(
        {
          data: assertCacheControlAt(0, 'Hello!', {
            type: 'ephemeral',
            ttl: '5m'
          })
        },
        {
          data: mockResponseStream,
          status: 200,
          headers: { 'content-type': 'text/event-stream' }
        },
        endpoint
      );

      const client = new OrchestrationClient(config, { maxRetries: 0 });
      const stream = await client.stream(messages, {
        cache_control: { type: 'ephemeral', ttl: '5m' }
      });
      for await (const _chunk of stream) {
        // drain
      }
      expect(scope.isDone()).toBe(true);
    });
  });
});
