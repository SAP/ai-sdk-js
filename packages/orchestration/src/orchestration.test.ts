import { createLogger } from '@sap-cloud-sdk/util';

import nock from 'nock';

import {
  mockClientCredentialsGrantCall,
  mockDeploymentsList,
  mockInference,
  parseFileToString,
  parseMockResponse
} from '../../../test-util/mock-http.ts';
import { Orchestration } from './new/orchestration.ts';
import { OrchestrationResponse } from './orchestration-response.ts';
import { OrchestrationStreamResponse } from './orchestration-stream-response.ts';

import type {
  ChatMessages,
  CompletionPostRequest,
  CompletionPostResponse
} from './client/api/schema/index.ts';

const streamMockResponse = await parseFileToString(
  'orchestration',
  'orchestration-chat-completion-stream-chunks.txt'
);

createLogger({
  package: 'orchestration',
  messageContext: 'orchestration'
});

describe('Orchestration client fluent builder API', () => {
  const messages: ChatMessages = [{ role: 'user', content: 'Hello {{?name}}' }];
  const filtering = {
    input: { filters: [{ type: 'azure_content_safety' as const }] }
  };
  const filteringWire = {
    input: { filters: [{ type: 'azure_content_safety' }] }
  };
  let mockResponse: CompletionPostResponse;

  beforeAll(async () => {
    mockResponse = await parseMockResponse<CompletionPostResponse>(
      'orchestration',
      'orchestration-chat-completion-success-response.json'
    );
  });

  beforeEach(() => {
    mockClientCredentialsGrantCall();
    mockDeploymentsList({ scenarioId: 'orchestration' }, { id: '1234' });
  });

  afterEach(() => {
    nock.cleanAll();
  });

  /**
   * Mock the completion endpoint to expect exactly `data` as the request body.
   * @param data - The expected wire body.
   * @param response - The mock response, a JSON object or the stream chunks.
   */
  function mockCompletion(
    data: Record<string, any>,
    response: CompletionPostResponse | string = mockResponse
  ): void {
    mockInference(
      { data },
      { data: response, status: 200 },
      { url: 'inference/deployments/1234/v2/completion' }
    );
  }

  describe('completion.create', () => {
    it('sends a model-only request with inline messages', async () => {
      mockCompletion({
        config: {
          modules: {
            prompt_templating: {
              model: { name: 'gpt-5.4-nano' },
              prompt: { template: messages }
            }
          }
        }
      });

      const response = await new Orchestration().completion.create({
        model: 'gpt-5.4-nano',
        messages
      });

      expect(response).toBeInstanceOf(OrchestrationResponse);
      expect(response._data).toEqual(mockResponse);
    });

    it('expands the model shorthand, and sends placeholder values and message history', async () => {
      const messagesHistory: ChatMessages = [
        { role: 'user', content: 'Earlier turn' }
      ];
      mockCompletion({
        config: {
          modules: {
            prompt_templating: {
              model: { name: 'gpt-5.4-nano', params: { max_tokens: 50 } },
              prompt: { template: messages }
            }
          }
        },
        placeholder_values: { name: 'World' },
        messages_history: messagesHistory
      });

      const response = await new Orchestration().completion.create({
        model: { name: 'gpt-5.4-nano', params: { max_tokens: 50 } },
        messages,
        placeholderValues: { name: 'World' },
        messagesHistory
      });

      expect(response).toBeInstanceOf(OrchestrationResponse);
    });

    it('streams when `stream` is set', async () => {
      mockCompletion(
        {
          config: {
            stream: { enabled: true },
            modules: {
              prompt_templating: {
                model: {
                  name: 'gpt-5.4-nano',
                  params: { stream_options: { include_usage: true } }
                },
                prompt: { template: messages }
              }
            }
          }
        },
        streamMockResponse
      );

      const response = await new Orchestration().completion.create({
        model: 'gpt-5.4-nano',
        messages,
        stream: true
      });

      expect(response).toBeInstanceOf(OrchestrationStreamResponse);
    });

    it('sends a remote template reference', async () => {
      mockCompletion({
        config: {
          modules: {
            prompt_templating: {
              model: { name: 'gpt-5.4-nano' },
              prompt: { template_ref: { id: 'template-id' } }
            }
          }
        },
        placeholder_values: { name: 'World' }
      });

      const response = await new Orchestration().completion.create({
        model: 'gpt-5.4-nano',
        template_ref: { id: 'template-id' },
        placeholderValues: { name: 'World' }
      });

      expect(response).toBeInstanceOf(OrchestrationResponse);
    });

    it('spreads one shared configuration across every fallback with `promptConfigs`', async () => {
      mockCompletion({
        config: {
          modules: [
            {
              prompt_templating: {
                model: { name: 'gpt-5.4-nano' },
                prompt: { template: messages }
              }
            },
            {
              prompt_templating: {
                model: { name: 'gpt-5.4' },
                prompt: { template: messages }
              }
            }
          ]
        }
      });

      const response = await new Orchestration().completion.create({
        promptConfigs: [
          { model: 'gpt-5.4-nano', messages },
          { model: 'gpt-5.4', messages }
        ]
      });

      expect(response).toBeInstanceOf(OrchestrationResponse);
    });
  });

  describe('completion.withModules', () => {
    it('adds the non-prompt modules to a single request', async () => {
      mockCompletion({
        config: {
          modules: {
            prompt_templating: {
              model: { name: 'gpt-5.4-nano' },
              prompt: { template: messages }
            },
            filtering: filteringWire
          }
        }
      });

      const response = await new Orchestration().completion
        .withModules({ filtering })
        .create({ model: 'gpt-5.4-nano', messages });

      expect(response).toBeInstanceOf(OrchestrationResponse);
      expect(response._data).toEqual(mockResponse);
    });

    it('pairs a module list with the fallback entries by position', async () => {
      mockCompletion({
        config: {
          modules: [
            {
              prompt_templating: {
                model: { name: 'gpt-5.4-nano' },
                prompt: { template: messages }
              },
              filtering: filteringWire
            },
            {
              prompt_templating: {
                model: { name: 'gpt-5.4' },
                prompt: { template: messages }
              }
            }
          ]
        }
      });

      const response = await new Orchestration().completion
        .withModules([{ filtering }, {}])
        .create({
          promptConfigs: [
            { model: 'gpt-5.4-nano', messages },
            { model: 'gpt-5.4', messages }
          ]
        });

      expect(response).toBeInstanceOf(OrchestrationResponse);
    });

    it('throws when the number of fallback entries does not match the module list', async () => {
      await expect(
        new Orchestration().completion
          .withModules([{ filtering }, {}])
          .create({ promptConfigs: [{ model: 'gpt-5.4-nano', messages }] })
      ).rejects.toThrow(/Expected 2 fallback entries/);
    });
  });

  describe('completion.withConfigRef', () => {
    it('sends the stored configuration unchanged', async () => {
      mockCompletion({
        config_ref: { id: 'config-id' },
        config: { stream: { enabled: false } },
        placeholder_values: { name: 'World' }
      });

      const response = await new Orchestration().completion
        .withConfigRef({ id: 'config-id' })
        .create({ placeholderValues: { name: 'World' } });

      expect(response).toBeInstanceOf(OrchestrationResponse);
    });

    it('merges module overrides and the per-call prompt into the stored configuration', async () => {
      mockCompletion(
        {
          config_ref: { id: 'config-id' },
          config: {
            modules: {
              filtering: filteringWire,
              prompt_templating: {
                model: { name: 'gpt-5.4-nano' },
                prompt: { template: messages }
              }
            },
            stream: { enabled: true }
          }
        },
        streamMockResponse
      );

      const response = await new Orchestration().completion
        .withConfigRef({ id: 'config-id' })
        .withModules({ filtering })
        .create({ model: 'gpt-5.4-nano', messages, stream: true });

      expect(response).toBeInstanceOf(OrchestrationStreamResponse);
    });

    it('references a stored configuration by scenario, name and version', async () => {
      const configRef = {
        scenario: 'scenario',
        name: 'name',
        version: '1.0.0'
      };
      mockCompletion({
        config_ref: configRef,
        config: { stream: { enabled: false } }
      });

      const response = await new Orchestration().completion
        .withConfigRef(configRef)
        .create();

      expect(response).toBeInstanceOf(OrchestrationResponse);
    });
  });

  describe('completion.post', () => {
    const wireBody: CompletionPostRequest = {
      config: {
        modules: {
          prompt_templating: {
            model: { name: 'gpt-5.4-nano' },
            prompt: { template: messages }
          }
        }
      }
    };

    it('sends a request body object as is', async () => {
      mockCompletion(wireBody);

      const response = await new Orchestration().completion.post(wireBody);

      expect(response).toBeInstanceOf(OrchestrationResponse);
      expect(response._data).toEqual(mockResponse);
    });

    it('sends a JSON string as is', async () => {
      mockCompletion(wireBody);

      const response = await new Orchestration().completion.post(
        JSON.stringify(wireBody)
      );

      expect(response).toBeInstanceOf(OrchestrationResponse);
    });

    it('streams when the body sets `config.stream.enabled`', async () => {
      const streamBody = {
        config: { ...wireBody.config, stream: { enabled: true } }
      } as CompletionPostRequest;
      mockCompletion(streamBody, streamMockResponse);

      const response = await new Orchestration().completion.post(streamBody);

      expect(response).toBeInstanceOf(OrchestrationStreamResponse);
    });

    it('throws when given an invalid JSON string', async () => {
      await expect(
        new Orchestration().completion.post('{ not valid json')
      ).rejects.toThrow(/Could not parse JSON/);
    });
  });
});
