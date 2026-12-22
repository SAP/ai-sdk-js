import {
  OrchestrationClient,
  Orchestration,
  buildAzureContentSafetyFilter,
  buildDocumentGroundingConfig,
  buildLlamaGuard38BFilter,
  buildGraniteGuardian41Filter,
  buildDpiMaskingProvider,
  buildTranslationConfig,
  isConfigReference
} from '@sap-ai-sdk/orchestration';

import { expectError, expectType, expectAssignable } from 'tsd';

import type {
  ChatModel,
  LlmModelParams,
  OrchestrationResponse,
  GroundingModule,
  AzureContentSafetyFilterReturnType,
  AssistantChatMessage,
  TranslationReturnType,
  LlamaGuard38BFilterReturnType,
  GraniteGuardian41FilterReturnType,
  OrchestrationConfigRef,
  OrchestrationStreamResponse,
  OrchestrationStreamChunkResponse,
  OrchestrationModuleConfigList,
  StreamOptions,
  ModuleStreamOptions
} from '@sap-ai-sdk/orchestration';
import type {
  CompletionPostResponse,
  TokenUsage,
  ChatMessages,
  DpiConfig,
  MessageToolCalls,
  OrchestrationError
} from '@sap-ai-sdk/orchestration/internal.js';

/**
 * Chat Completion.
 */
expectType<Promise<OrchestrationResponse>>(
  new OrchestrationClient({
    promptTemplating: {
      model: {
        name: 'gpt-5.4-nano'
      }
    }
  }).chatCompletion()
);

/**
 * Chat Completion with deploymentId.
 */
expectType<Promise<OrchestrationResponse>>(
  new OrchestrationClient(
    {
      promptTemplating: {
        model: {
          name: 'gpt-5.4-nano'
        }
      }
    },
    { deploymentId: 'deploymentId' }
  ).chatCompletion()
);

expectType<CompletionPostResponse>(
  (
    await new OrchestrationClient({
      promptTemplating: {
        model: {
          name: 'gpt-5.4-nano'
        },
        prompt: {
          defaults: { name: 'Bob' }
        }
      }
    }).chatCompletion({
      messages: [{ role: 'user', content: 'Hello! {{?name}}' }]
    })
  )._data
);

expectType<string | undefined>(
  (
    await new OrchestrationClient({
      promptTemplating: {
        model: {
          name: 'gpt-5.4-nano'
        },
        prompt: {
          template: [{ role: 'user', content: 'Hello!' }]
        }
      }
    }).chatCompletion()
  ).getContent()
);

expectType<string | undefined>(
  (
    await new OrchestrationClient({
      promptTemplating: {
        model: {
          name: 'gpt-5.4-nano'
        },
        prompt: {
          template: [{ role: 'user', content: 'Hello!' }]
        }
      }
    }).chatCompletion()
  ).getFinishReason()
);

expectType<TokenUsage>(
  (
    await new OrchestrationClient({
      promptTemplating: {
        model: {
          name: 'gpt-5.4-nano'
        },
        prompt: {
          template: [{ role: 'user', content: 'Hello!' }]
        }
      }
    }).chatCompletion()
  ).getTokenUsage()
);

expectType<ChatMessages>(
  (
    await new OrchestrationClient({
      promptTemplating: {
        model: {
          name: 'gpt-5.4-nano'
        },
        prompt: {
          template: [{ role: 'user', content: 'Hello!' }]
        }
      }
    }).chatCompletion()
  ).getAllMessages()
);

expectType<MessageToolCalls | undefined>(
  (
    await new OrchestrationClient({
      promptTemplating: {
        model: {
          name: 'gpt-5.4-nano'
        },
        prompt: {
          template: [{ role: 'user', content: 'Hello!' }]
        }
      }
    }).chatCompletion()
  ).getToolCalls()
);

expectType<string | undefined>(
  (
    await new OrchestrationClient({
      promptTemplating: {
        model: {
          name: 'gpt-5.4-nano'
        },
        prompt: {
          template: [{ role: 'user', content: 'Hello!' }]
        }
      }
    }).chatCompletion()
  ).getRefusal()
);

expectType<AssistantChatMessage | undefined>(
  (
    await new OrchestrationClient({
      promptTemplating: {
        model: {
          name: 'gpt-5.4-nano'
        },
        prompt: {
          template: [{ role: 'user', content: 'Hello!' }]
        }
      }
    }).chatCompletion()
  ).getAssistantMessage()
);

expectType<Promise<OrchestrationResponse>>(
  new OrchestrationClient(
    {
      promptTemplating: {
        model: {
          name: 'gpt-5.4-nano'
        },
        prompt: {
          template: [{ role: 'user', content: 'Hello!' }]
        }
      }
    },
    {
      resourceGroup: 'resourceGroup'
    },
    {
      destinationName: 'destinationName',
      useCache: false
    }
  ).chatCompletion()
);

/**
 * Chat Completion with optional parameters.
 */
expectType<Promise<OrchestrationResponse>>(
  new OrchestrationClient({
    promptTemplating: {
      model: {
        name: 'gpt-5.4-nano',
        params: { max_tokens: 50 }
      },
      prompt: {
        template: [{ role: 'user', content: 'Hello!' }]
      }
    },
    filtering: {
      input: {
        filters: [
          {
            type: 'azure_content_safety',
            config: {
              hate: 0,
              self_harm: 2,
              sexual: 4,
              violence: 6
            }
          }
        ]
      },
      output: {
        filters: [
          {
            type: 'azure_content_safety',
            config: {
              hate: 6,
              self_harm: 4,
              sexual: 2,
              violence: 0
            }
          }
        ]
      }
    }
  }).chatCompletion(
    {
      messagesHistory: [
        {
          content:
            'You are a helpful assistant who remembers all details the user shares with you.',
          role: 'system'
        },
        {
          content: 'Hi! Im {{?name}}',
          role: 'user'
        }
      ],
      placeholderValues: {
        name: 'Bob'
      }
    },
    {
      params: {
        apiVersion: '2024-02-01'
      }
    }
  )
);

/**
 * Chat Completion with JSON configuration.
 */
expectType<Promise<OrchestrationResponse>>(
  new OrchestrationClient(`{
    "module_configurations": {
      "llm_module_config": {
        "model_name": "gpt-5.4-nano",
        "model_params": {
          "max_tokens": 50
        }
      },
      "templating_module_config": {
        "template": [{ "role": "user", "content": "Hello!" }]
      }
    }
  }`).chatCompletion()
);

/**
 * Orchestration completion parameters cannot be empty.
 */
expectError(new OrchestrationClient({}).chatCompletion());

/**
 * Either template or template_ref should be provided in prompt.
 */
expectError(
  new OrchestrationClient({
    promptTemplating: {
      model: {
        name: 'gpt-5.4-nano'
      },
      prompt: {
        template: [{ role: 'user', content: 'Hello!' }],
        template_ref: { id: 'template_id' }
      }
    }
  }).chatCompletion()
);

/**
 * Model_name is mandatory in llm_module_config.
 */
expectError(
  new OrchestrationClient({
    promptTemplating: {
      model: {
        params: { max_tokens: 50 }
      },
      prompt: {
        template: [{ role: 'user', content: 'Hello!' }]
      }
    }
  }).chatCompletion()
);

/**
 * Template role should be predefined string literals.
 */
expectError(
  new OrchestrationClient({
    promptTemplating: {
      model: {
        name: 'gpt-5.4-nano'
      },
      prompt: {
        template: [{ role: 'not-exist', content: 'Hello!' }]
      }
    }
  })
);

/**
 * Tool message should have tool_call_id.
 */
expectError(
  new OrchestrationClient({
    promptTemplating: {
      model: {
        name: 'gpt-5.4-nano'
      },
      prompt: {
        template: [{ role: 'tool', content: 'Hello!' }]
      }
    }
  })
);

/**
 * Model parameters should accept known typed parameters and arbitrary parameters.
 */
expectAssignable<LlmModelParams>({
  max_tokens: 50,
  max_completion_tokens: 50,
  random_property: 'random - value'
});

/**
 * `max_completion_tokens` is explicitly typed as a number, not merely accepted
 * via the `& Record<string, any>` index signature.
 */
const llmModelParamsTokenCheck = {} as LlmModelParams;
expectType<number | undefined>(llmModelParamsTokenCheck.max_completion_tokens);
expectError<LlmModelParams>({ max_completion_tokens: 'not-a-number' });

/**
 * Model parameters should adhere to OrchestrationCompletionParameters.// Todo: Check if additional checks can be added for model_params.
 */
expectType<Promise<OrchestrationResponse>>(
  new OrchestrationClient({
    promptTemplating: {
      model: {
        name: 'gpt-5.4-nano',
        params: {
          max_tokens: 50,
          random_property: 'random - value'
        }
      },
      prompt: {
        template: [{ role: 'user', content: 'Hello!' }]
      }
    }
  }).chatCompletion()
);

expectAssignable<ChatModel>('custom-model');

/**
 * Filtering Util for Azure content safety.
 */
expectType<AzureContentSafetyFilterReturnType<'input'>>(
  buildAzureContentSafetyFilter('input', {
    hate: 'ALLOW_ALL',
    self_harm: 'ALLOW_SAFE_LOW',
    sexual: 'ALLOW_SAFE_LOW_MEDIUM',
    violence: 'ALLOW_SAFE',
    prompt_shield: true
  })
);

expectError<AzureContentSafetyFilterReturnType<'input'>>(
  buildAzureContentSafetyFilter('input', {
    hate: 2,
    self_harm: 4
  })
);

expectError<AzureContentSafetyFilterReturnType<'output'>>(
  buildAzureContentSafetyFilter('output', {
    hate: 'ALLOW_ALL',
    self_harm: 'ALLOW_SAFE_LOW',
    sexual: 'ALLOW_SAFE_LOW_MEDIUM',
    violence: 'ALLOW_SAFE',
    prompt_shield: true
  })
);

expectType<AzureContentSafetyFilterReturnType<'output'>>(
  buildAzureContentSafetyFilter('output', {
    hate: 'ALLOW_SAFE',
    protected_material_code: true
  })
);

expectError<AzureContentSafetyFilterReturnType<'input'>>(
  buildAzureContentSafetyFilter('input', {
    hate: 'ALLOW_SAFE',
    protected_material_code: true
  })
);

/**
 * Filtering Util for Llama guard.
 */
expectType<LlamaGuard38BFilterReturnType<'input'>>(
  buildLlamaGuard38BFilter('input', ['code_interpreter_abuse', 'defamation'])
);

expectType<LlamaGuard38BFilterReturnType<'output'>>(
  buildLlamaGuard38BFilter('output', ['elections'])
);

expectError<LlamaGuard38BFilterReturnType<'input'>>(
  buildLlamaGuard38BFilter('input')
);

expectError<LlamaGuard38BFilterReturnType<'input'>>(
  buildLlamaGuard38BFilter('input', 'unknown-string')
);

expectError<LlamaGuard38BFilterReturnType<'input'>>(
  buildLlamaGuard38BFilter('output', [])
);

/**
 * Filtering Util for Granite Guardian.
 */
expectType<GraniteGuardian41FilterReturnType>(
  buildGraniteGuardian41Filter(['harm'])
);

expectType<GraniteGuardian41FilterReturnType>(
  buildGraniteGuardian41Filter(['harm'], { enable_reasoning: true })
);

// Empty category list must be a compile error (non-empty tuple).
expectError(buildGraniteGuardian41Filter([]));

// Missing categories must be a compile error.
expectError(buildGraniteGuardian41Filter());

// Unknown category must be a compile error.
expectError(buildGraniteGuardian41Filter(['unknown-category']));

/**
 * Grounding util.
 */
expectType<GroundingModule>(
  buildDocumentGroundingConfig({
    placeholders: {
      input: ['test'],
      output: 'test'
    }
  })
);

expectError<GroundingModule>(
  buildDocumentGroundingConfig({
    placeholders: {
      input: ['test']
    }
  })
);

expectType<GroundingModule>(
  buildDocumentGroundingConfig({
    placeholders: {
      input: ['test'],
      output: 'test'
    },
    filters: [{ id: 'test' }]
  })
);

/**
 * Translation util.
 */
expectType<TranslationReturnType<'input'>>(
  buildTranslationConfig('input', {
    sourceLanguage: 'de-DE',
    targetLanguage: 'en-US'
  })
);

expectType<TranslationReturnType<'output'>>(
  buildTranslationConfig('output', {
    sourceLanguage: 'en-US',
    targetLanguage: 'fr-FR'
  })
);

expectError<TranslationReturnType<'input'>>(buildTranslationConfig('input'));

expectError<TranslationReturnType<'input'>>(
  buildTranslationConfig('input', {
    sourceLanguage: 'de-DE'
  })
);

expectError<TranslationReturnType<'input'>>(
  buildTranslationConfig('input', {})
);

expectError<TranslationReturnType<'input'>>(
  buildTranslationConfig('unknown-type', {
    sourceLanguage: 'de-DE',
    targetLanguage: 'en-US'
  })
);

/**
 * Masking util.
 */
expectType<DpiConfig>(
  buildDpiMaskingProvider({
    method: 'anonymization',
    entities: ['profile-address'],
    allowlist: ['SAP', 'Joule'],
    mask_grounding_input: false
  })
);

expectError<DpiConfig>(
  buildDpiMaskingProvider({
    method: 'anonymization',
    entities: []
  })
);

/**
 * Translation config with applyTo selector for placeholders.
 */
expectType<TranslationReturnType<'input'>>(
  buildTranslationConfig('input', {
    sourceLanguage: 'de-DE',
    targetLanguage: 'en-US',
    applyTo: [
      {
        category: 'placeholders',
        items: ['user_input', 'context'],
        sourceLanguage: 'de-DE'
      }
    ]
  })
);

/**
 * Config Reference Types.
 */
expectAssignable<OrchestrationConfigRef>({
  id: 'f47ac10b-58cc-4372-a567-0e02b2c3d479'
});

expectAssignable<OrchestrationConfigRef>({
  scenario: 'foundation-models',
  name: 'my-orchestration-config',
  version: '1.0.0'
});

/**
 * Config reference cannot have both ID and name/scenario/version (Xor enforcement).
 */
expectError<OrchestrationConfigRef>({
  id: 'some-id',
  scenario: 'foundation-models',
  name: 'my-orchestration-config',
  version: '1.0.0'
});

/**
 * Config reference by name requires all three fields: scenario, name, version.
 */
expectError<OrchestrationConfigRef>({
  scenario: 'foundation-models',
  name: 'my-orchestration-config'
});

expectError<OrchestrationConfigRef>({
  name: 'my-orchestration-config',
  version: '1.0.0'
});

/**
 * Empty config reference should be an error.
 */
expectError<OrchestrationConfigRef>({});

/**
 * Chat Completion with Config References.
 */

expectType<Promise<OrchestrationResponse>>(
  new OrchestrationClient({
    id: 'f47ac10b-58cc-4372-a567-0e02b2c3d479'
  }).chatCompletion()
);

expectType<Promise<OrchestrationResponse>>(
  new OrchestrationClient({
    scenario: 'foundation-models',
    name: 'my-orchestration-config',
    version: '1.0.0'
  }).chatCompletion()
);

expectType<Promise<OrchestrationResponse>>(
  new OrchestrationClient({
    id: 'test-config-id'
  }).chatCompletion({
    placeholderValues: {
      topic: 'AI',
      context: 'technology'
    }
  })
);

expectType<Promise<OrchestrationResponse>>(
  new OrchestrationClient({
    id: 'test-config-id'
  }).chatCompletion({
    placeholderValues: { name: 'Alice' },
    messagesHistory: [
      { role: 'system', content: 'You are a helpful assistant.' }
    ]
  })
);

expectError(
  new OrchestrationClient({
    id: 'test-config-id',
    promptTemplating: {
      model: { name: 'gpt-5.4-nano' },
      prompt: { template: [{ role: 'user', content: 'Hello!' }] }
    }
  }).chatCompletion({
    placeholderValues: { name: 'Alice' },
    messagesHistory: [
      { role: 'system', content: 'You are a helpful assistant.' }
    ]
  })
);

/**
 * Streaming with Config References.
 */
expectType<
  Promise<OrchestrationStreamResponse<OrchestrationStreamChunkResponse>>
>(
  new OrchestrationClient({
    id: 'test-config-id'
  }).stream()
);

expectType<
  Promise<OrchestrationStreamResponse<OrchestrationStreamChunkResponse>>
>(
  new OrchestrationClient({
    scenario: 'streaming-test',
    name: 'stream-config',
    version: '1.0.0'
  }).stream({
    placeholderValues: { topic: 'AI' }
  })
);

/**
 * Messages can be passed with a prompt template reference and will be routed to messages_history.
 */
expectType<Promise<OrchestrationResponse>>(
  new OrchestrationClient({
    promptTemplating: {
      prompt: { template_ref: { id: 'template-id' } },
      model: { name: 'gpt-5-mini' }
    }
  }).chatCompletion({
    messages: [{ role: 'user', content: 'Hello!' }]
  })
);

/**
 * isConfigReference function should be importable as a value (not just a type).
 */
expectType<boolean>(
  isConfigReference({
    id: 'test-config-id'
  })
);

expectType<boolean>(
  isConfigReference({
    scenario: 'foundation-models',
    name: 'my-orchestration-config',
    version: '1.0.0'
  })
);

expectType<boolean>(
  isConfigReference({
    promptTemplating: {
      model: {
        name: 'gpt-5.4-nano'
      }
    }
  })
);

/**
 * Module Fallback Configs (OrchestrationModuleConfigList).
 */
expectAssignable<OrchestrationModuleConfigList>([
  {
    promptTemplating: {
      model: { name: 'gpt-5.4-nano', timeout: 5 },
      prompt: { template: [{ role: 'user', content: 'Hello' }] }
    }
  },
  {
    promptTemplating: {
      model: { name: 'gpt-5.4-nano' },
      prompt: { template: [{ role: 'user', content: 'Hello' }] }
    }
  }
]);

/**
 * Module fallback config array must not be empty.
 */
expectError<OrchestrationModuleConfigList>([]);

/**
 * Module fallback config array elements must be valid OrchestrationModuleConfig objects.
 */
expectError<OrchestrationModuleConfigList>([
  { promptTemplating: { model: { name: 'gpt-5.4-nano' } } },
  { invalidProperty: 'not-a-valid-config' }
]);

/**
 * Chat Completion with module fallback configs.
 */
expectType<Promise<OrchestrationResponse>>(
  new OrchestrationClient([
    {
      promptTemplating: {
        model: { name: 'gpt-5.4-nano', timeout: 5 },
        prompt: { template: [{ role: 'user', content: 'Try primary model' }] }
      }
    },
    {
      promptTemplating: {
        model: { name: 'gpt-5.4-nano' },
        prompt: { template: [{ role: 'user', content: 'Fallback model' }] }
      }
    }
  ]).chatCompletion()
);

/**
 * Streaming with module fallback configs.
 */
expectType<
  Promise<OrchestrationStreamResponse<OrchestrationStreamChunkResponse>>
>(
  new OrchestrationClient([
    {
      promptTemplating: {
        model: { name: 'gpt-5.4-nano' },
        prompt: { template: [{ role: 'user', content: 'Primary' }] }
      }
    },
    {
      promptTemplating: {
        model: { name: 'gpt-5.4-nano' },
        prompt: { template: [{ role: 'user', content: 'Fallback' }] }
      }
    }
  ]).stream()
);

/**
 * StreamOptions type with object overrides.
 */
expectAssignable<StreamOptions>({
  global: { chunk_size: 100 },
  promptTemplating: { include_usage: false },
  overrides: {
    0: { promptTemplating: { include_usage: true } }
  }
});

/**
 * StreamOptions type with array overrides.
 */
expectAssignable<StreamOptions>({
  global: { chunk_size: 100 },
  promptTemplating: { include_usage: false },
  overrides: [{ promptTemplating: { include_usage: true } }]
});

/**
 * StreamOptions with non-integer keys in overrides should be an error.
 */
expectError<StreamOptions>({
  global: { chunk_size: 100 },
  overrides: {
    'not-a-number': { promptTemplating: { include_usage: true } }
  }
});

/**
 * StreamOptions can have only base properties without overrides/global.
 */
expectAssignable<StreamOptions>({
  promptTemplating: { include_usage: true }
});

/**
 * StreamOptions can have only overrides.
 */
expectAssignable<StreamOptions>({
  overrides: {
    0: { promptTemplating: { include_usage: true } },
    1: { outputFiltering: { overlap: 50 } }
  }
});

/**
 * StreamOptions overrides cannot have global property.
 */
expectError<StreamOptions>({
  overrides: [{ global: { chunk_size: 100 } }]
});

expectError<ModuleStreamOptions>({
  global: { chunk_size: 100 },
  promptTemplating: { include_usage: true }
});

/**
 * Streaming with single config and single stream options.
 */
expectType<
  Promise<OrchestrationStreamResponse<OrchestrationStreamChunkResponse>>
>(
  new OrchestrationClient({
    promptTemplating: {
      model: { name: 'gpt-5.4-nano' },
      prompt: { template: [{ role: 'user', content: 'Hello' }] }
    }
  }).stream({}, undefined, {
    global: { chunk_size: 100 },
    promptTemplating: { include_usage: true }
  })
);

/**
 * Streaming with module fallback configs and StreamOptions.
 */
expectType<
  Promise<OrchestrationStreamResponse<OrchestrationStreamChunkResponse>>
>(
  new OrchestrationClient([
    {
      promptTemplating: {
        model: { name: 'gpt-5.4' },
        prompt: { template: [{ role: 'user', content: 'Primary' }] }
      }
    },
    {
      promptTemplating: {
        model: { name: 'gpt-5.4-nano' },
        prompt: { template: [{ role: 'user', content: 'Fallback' }] }
      }
    }
  ]).stream({}, undefined, {
    global: { chunk_size: 100 },
    promptTemplating: { include_usage: false },
    overrides: {
      0: { promptTemplating: { include_usage: true } }
    }
  })
);

/**
 * Streaming with module fallback configs and array-based overrides.
 */
expectType<
  Promise<OrchestrationStreamResponse<OrchestrationStreamChunkResponse>>
>(
  new OrchestrationClient([
    {
      promptTemplating: {
        model: { name: 'gpt-5.4' },
        prompt: { template: [{ role: 'user', content: 'Primary' }] }
      }
    },
    {
      promptTemplating: {
        model: { name: 'gpt-5.4-nano' },
        prompt: { template: [{ role: 'user', content: 'Fallback' }] }
      }
    }
  ]).stream({}, undefined, {
    global: { chunk_size: 100 },
    overrides: [
      { promptTemplating: { include_usage: true } },
      { promptTemplating: { include_usage: false } }
    ]
  })
);

/**
 * GetIntermediateFailures() method on OrchestrationResponse.
 */
expectType<OrchestrationError[] | undefined>(
  (
    await new OrchestrationClient([
      {
        promptTemplating: {
          model: { name: 'gpt-5.4-nano' },
          prompt: { template: [{ role: 'user', content: 'Test' }] }
        }
      }
    ]).chatCompletion()
  ).getIntermediateFailures()
);

/**
 * Fluent builder API — prompt typing and stream-overload typing.
 */
const { completion } = new Orchestration();
const nonPromptModules = {
  filtering: { input: { filters: [buildAzureContentSafetyFilter('input')] } }
};
const userMessages: ChatMessages = [{ role: 'user', content: 'Hello' }];
const builderConfigRefById: OrchestrationConfigRef = { id: 'config-id' };

// `completion.create`: non-streaming call returns a response.
expectType<Promise<OrchestrationResponse>>(
  completion.create({ model: 'gpt-5.4-nano', messages: userMessages })
);

// `completion.create`: `stream: true` returns a stream response.
expectType<
  Promise<OrchestrationStreamResponse<OrchestrationStreamChunkResponse>>
>(
  completion.create({
    model: 'gpt-5.4-nano',
    messages: userMessages,
    stream: true
  })
);

// `completion.create`: a stream options object also returns a stream response.
expectType<
  Promise<OrchestrationStreamResponse<OrchestrationStreamChunkResponse>>
>(
  completion.create({
    model: 'gpt-5.4-nano',
    messages: userMessages,
    stream: { chunk_size: 100 }
  })
);

// `completion.create`: `stream: false` returns a response.
expectType<Promise<OrchestrationResponse>>(
  completion.create({
    model: 'gpt-5.4-nano',
    messages: userMessages,
    stream: false
  })
);

// `completion.create`: model details and inline template options are accepted.
expectType<Promise<OrchestrationResponse>>(
  completion.create({
    model: { name: 'gpt-5.4-nano', params: { max_tokens: 50 } },
    messages: userMessages,
    response_format: { type: 'text' },
    tools: []
  })
);

// `completion.create`: a remote template reference replaces the messages.
expectType<Promise<OrchestrationResponse>>(
  completion.create({
    model: 'gpt-5.4-nano',
    template_ref: { id: 'template-id' }
  })
);

// `completion.create`: `model` is required.
expectError(completion.create({ messages: userMessages }));

// `completion.create`: `messages` and `template_ref` are mutually exclusive.
expectError(
  completion.create({
    model: 'gpt-5.4-nano',
    messages: userMessages,
    template_ref: { id: 'template-id' }
  })
);

// `completion.create`: fallback entries, each with its own prompt.
expectType<Promise<OrchestrationResponse>>(
  completion.create({
    promptConfigs: [
      { model: 'gpt-5.4-nano', messages: userMessages },
      { model: 'gpt-5.4', template_ref: { id: 'template-id' } }
    ]
  })
);

// `completion.create`: a fallback entry cannot combine `messages` and `template_ref`.
expectError(
  completion.create({
    promptConfigs: [
      {
        model: 'gpt-5.4-nano',
        messages: userMessages,
        template_ref: { id: 'template-id' }
      }
    ]
  })
);

// `withModules(config)`: takes only the non-prompt modules and returns a single-request builder.
expectType<Promise<OrchestrationResponse>>(
  completion
    .withModules(nonPromptModules)
    .create({ model: 'gpt-5.4-nano', messages: userMessages })
);

expectType<
  Promise<OrchestrationStreamResponse<OrchestrationStreamChunkResponse>>
>(
  completion
    .withModules(nonPromptModules)
    .create({ model: 'gpt-5.4-nano', messages: userMessages, stream: true })
);

// `withModules(config)`: `promptTemplating` belongs to `create`, not to the modules.
expectError(
  completion.withModules({
    promptTemplating: { model: { name: 'gpt-5.4-nano' } }
  })
);

// `withModules(config)`: a single-request builder does not accept fallback entries.
expectError(
  completion.withModules(nonPromptModules).create({
    promptConfigs: [{ model: 'gpt-5.4-nano', messages: userMessages }]
  })
);

// `withModules(list)`: returns a fallbacks builder whose `create` takes `promptConfigs`.
expectType<Promise<OrchestrationResponse>>(
  completion.withModules([nonPromptModules, {}]).create({
    promptConfigs: [
      { model: 'gpt-5.4-nano', messages: userMessages },
      { model: 'gpt-5.4', messages: userMessages }
    ]
  })
);

expectType<
  Promise<OrchestrationStreamResponse<OrchestrationStreamChunkResponse>>
>(
  completion.withModules([nonPromptModules, {}]).create({
    promptConfigs: [
      { model: 'gpt-5.4-nano', messages: userMessages },
      { model: 'gpt-5.4', messages: userMessages }
    ],
    stream: true
  })
);

// `withModules(list)`: a fallbacks builder does not accept a single prompt.
expectError(
  completion
    .withModules([nonPromptModules, {}])
    .create({ model: 'gpt-5.4-nano', messages: userMessages })
);

// `withConfigRef`: `create` with no arguments sends the stored configuration.
expectType<Promise<OrchestrationResponse>>(
  completion.withConfigRef(builderConfigRefById).create()
);

// `withConfigRef`: only the global per-call options are accepted without a prompt override.
expectType<Promise<OrchestrationResponse>>(
  completion
    .withConfigRef(builderConfigRefById)
    .create({ placeholderValues: { country: 'France' } })
);

expectType<
  Promise<OrchestrationStreamResponse<OrchestrationStreamChunkResponse>>
>(completion.withConfigRef(builderConfigRefById).create({ stream: true }));

// `withConfigRef`: `model` and `messages` override the stored prompt templating.
expectType<Promise<OrchestrationResponse>>(
  completion
    .withConfigRef(builderConfigRefById)
    .create({ model: 'gpt-5.4-nano', messages: userMessages })
);

// `withConfigRef`: `template_ref` overrides the stored prompt.
expectType<Promise<OrchestrationResponse>>(
  completion
    .withConfigRef(builderConfigRefById)
    .create({ template_ref: { id: 'template-id' } })
);

expectType<
  Promise<OrchestrationStreamResponse<OrchestrationStreamChunkResponse>>
>(
  completion
    .withConfigRef(builderConfigRefById)
    .create({ template_ref: { id: 'template-id' }, stream: true })
);

// `withConfigRef`: a config reference can also be addressed by scenario, name and version.
expectType<Promise<OrchestrationResponse>>(
  completion
    .withConfigRef({ scenario: 'scenario', name: 'name', version: '1.0.0' })
    .create()
);

// `withConfigRef().withModules()`: module overrides, then `create`.
expectType<Promise<OrchestrationResponse>>(
  completion
    .withConfigRef(builderConfigRefById)
    .withModules(nonPromptModules)
    .create({ model: 'gpt-5.4-nano', messages: userMessages })
);

// `withConfigRef().withModules()`: `prompt_templating` is not an override module.
expectError(
  completion.withConfigRef(builderConfigRefById).withModules({
    prompt_templating: { model: { name: 'gpt-5.4-nano' } }
  })
);

// `post`: takes a wire body or a JSON string and returns either response type.
expectType<
  Promise<
    | OrchestrationResponse
    | OrchestrationStreamResponse<OrchestrationStreamChunkResponse>
  >
>(completion.post('{}'));
