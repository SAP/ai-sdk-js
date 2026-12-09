# @sap-ai-sdk/langchain

## 2.19.2

## 2.19.1

## 2.19.0

## 2.18.0

## 2.17.0

### Minor Changes

- [feat] Add reasoning content support to the Orchestration LangChain client.
  Reasoning blocks from model responses are surfaced in `AIMessage.additional_kwargs.reasoning_content`(preserving the `signature` for encrypted thinking), for both non-streaming and streaming responses.
  On subsequent turns, reasoning is forwarded back to the Orchestration service in `reasoning_content` from `additional_kwargs.reasoning_content`.
  Reasoning placed directly in message `content` is treated as output only and is not forwarded.

### Patch Changes

- [fix] Additional `additional_kwargs` properties (including `tool_calls`, `intermediate_results`, and `reasoning_content`) are now correctly placed on the `AIMessage` instead of the generation object.

- [fix] Avoid retrying irrecoverable orchestration request and unsupported-model errors.

## 2.16.0

### Patch Changes

- 4cda527: [fix] Normalize invalid tool message content to empty string to prevent AI Core 400 errors when MCP tools return empty results.
- Updated dependencies [0da56e2]
- Updated dependencies [3483acb]
- Updated dependencies [94b36e5]
- Updated dependencies [4b2c014]
  - @sap-ai-sdk/core@2.16.0
  - @sap-ai-sdk/ai-api@2.16.0
  - @sap-ai-sdk/foundation-models@2.16.0
  - @sap-ai-sdk/orchestration@2.16.0

## 2.15.0

### Minor Changes

- 070b309: [feat] Add `orchestrationPromptCachingMiddleware()` middleware for the LangChain Orchestration client, exported from `@sap-ai-sdk/langchain/orchestration/prompt-caching-middleware`.
  It enables automatic cache control for orchestration requests.
  The middleware requires the optional `langchain` peer dependency to be installed.

### Patch Changes

- Updated dependencies [b61cb53]
- Updated dependencies [b61cb53]
- Updated dependencies [a5407c8]
  - @sap-ai-sdk/orchestration@2.15.0
  - @sap-ai-sdk/core@2.15.0
  - @sap-ai-sdk/ai-api@2.15.0
  - @sap-ai-sdk/foundation-models@2.15.0

## 2.14.0

### Patch Changes

- 4003a12: [fix] Skip tool and assistant messages when applying `cache_control`, using the last applicable message (system, user, or developer) instead.
  Some models do not support `cache_control` on `tool` messages.
- Updated dependencies [cca7edd]
- Updated dependencies [b986b70]
- Updated dependencies [b986b70]
- Updated dependencies [cca7edd]
  - @sap-ai-sdk/core@2.14.0
  - @sap-ai-sdk/orchestration@2.14.0
  - @sap-ai-sdk/ai-api@2.14.0
  - @sap-ai-sdk/foundation-models@2.14.0

## 2.13.0

### Minor Changes

- fafd99e: [feat] Add `cache_control` call option to the LangChain orchestration client.
  When the `cache_control` option is set, a cache breakpoint is automatically applied to the request.

### Patch Changes

- fafd99e: [feat] Expose `cached_tokens` and `cache_creation_tokens` in `usage_metadata.input_token_details` for LangChain orchestration responses.
- Updated dependencies [11baf52]
- Updated dependencies [cb8ffe7]
- Updated dependencies [a8c9b29]
- Updated dependencies [6542a2a]
  - @sap-ai-sdk/core@2.13.0
  - @sap-ai-sdk/ai-api@2.13.0
  - @sap-ai-sdk/foundation-models@2.13.0
  - @sap-ai-sdk/orchestration@2.13.0

## 2.12.0

### Patch Changes

- 311dc08: [Fixed Issue] Fixed duplicate tools accumulating in LangChain orchestration client in some configurations on repeated invocations.
- Updated dependencies [0f10482]
- Updated dependencies [e944aa1]
- Updated dependencies [0b41bea]
- Updated dependencies [2faf4a8]
  - @sap-ai-sdk/core@2.12.0
  - @sap-ai-sdk/foundation-models@2.12.0
  - @sap-ai-sdk/ai-api@2.12.0
  - @sap-ai-sdk/orchestration@2.12.0

## 2.11.0

### Minor Changes

- dc2f5b1: [feat] Support orchestration prompt module fallbacks.

### Patch Changes

- Updated dependencies [f72bb58]
- Updated dependencies [cbcefb9]
- Updated dependencies [c8c0e41]
- Updated dependencies [75bb9a9]
- Updated dependencies [7db7237]
  - @sap-ai-sdk/orchestration@2.11.0
  - @sap-ai-sdk/core@2.11.0
  - @sap-ai-sdk/ai-api@2.11.0
  - @sap-ai-sdk/foundation-models@2.11.0

## 2.10.0

### Patch Changes

- Updated dependencies [a722171]
- Updated dependencies [a722171]
- Updated dependencies [a722171]
- Updated dependencies [8cb466a]
- Updated dependencies [cf767a9]
  - @sap-ai-sdk/foundation-models@2.10.0
  - @sap-ai-sdk/core@2.10.0
  - @sap-ai-sdk/orchestration@2.10.0
  - @sap-ai-sdk/ai-api@2.10.0

## 2.9.0

### Patch Changes

- Updated dependencies [cd3d8ed]
- Updated dependencies [8de0013]
- Updated dependencies [b822da9]
  - @sap-ai-sdk/core@2.9.0
  - @sap-ai-sdk/orchestration@2.9.0
  - @sap-ai-sdk/ai-api@2.9.0
  - @sap-ai-sdk/foundation-models@2.9.0

## 2.8.0

### Patch Changes

- Updated dependencies [3d12d4c]
- Updated dependencies [5501e7c]
  - @sap-ai-sdk/orchestration@2.8.0
  - @sap-ai-sdk/ai-api@2.8.0
  - @sap-ai-sdk/core@2.8.0
  - @sap-ai-sdk/foundation-models@2.8.0

## 2.7.0

### Minor Changes

- 4fce347: [feat] Support the `withStructuredOutput()` method in the Orchestration LangChain client.

### Patch Changes

- Updated dependencies [6b49479]
- Updated dependencies [b11b00c]
- Updated dependencies [8616d5e]
- Updated dependencies [56e9c3f]
- Updated dependencies [6b49479]
- Updated dependencies [6b49479]
- Updated dependencies [8616d5e]
- Updated dependencies [b12626b]
- Updated dependencies [8616d5e]
  - @sap-ai-sdk/orchestration@2.7.0
  - @sap-ai-sdk/core@2.7.0
  - @sap-ai-sdk/ai-api@2.7.0
  - @sap-ai-sdk/foundation-models@2.7.0

## 2.6.0

### Patch Changes

- Updated dependencies [f3b6dc5]
  - @sap-ai-sdk/orchestration@2.6.0
  - @sap-ai-sdk/ai-api@2.6.0
  - @sap-ai-sdk/core@2.6.0
  - @sap-ai-sdk/foundation-models@2.6.0

## 2.5.0

### Minor Changes

- 5b88f6f: [Compatibility Note] The `@langchain/core` package is now a peer dependency.
  You now have to install the `@langchain/core` package as a direct dependency of your project.
- b91e0a7: [feat] Support disabling streaming completely via the langchain option `disableStreaming`.
- b91e0a7: [feat] Support auto-streaming via the langchain option `streaming`. When enabled (e.g., transparently by LangGraph), responses are automatically streamed in `invoke()` calls.
- 5b88f6f: [Improvement] Move the `@langchain/core` package from dependencies to peer dependencies.
  This reduces the chance of version incompatibilities between langchain-related packages.

### Patch Changes

- 9ff7cec: [Fix] Pin `@langchain/core` to v1.1.8 to avoid a regression.
- Updated dependencies [2f19a40]
  - @sap-ai-sdk/orchestration@2.5.0
  - @sap-ai-sdk/ai-api@2.5.0
  - @sap-ai-sdk/core@2.5.0
  - @sap-ai-sdk/foundation-models@2.5.0

## 2.4.0

### Patch Changes

- Updated dependencies [aa097da]
- Updated dependencies [2e1d2c2]
  - @sap-ai-sdk/orchestration@2.4.0
  - @sap-ai-sdk/core@2.4.0
  - @sap-ai-sdk/ai-api@2.4.0
  - @sap-ai-sdk/foundation-models@2.4.0

## 2.3.0

### Minor Changes

- 7c9605d: [Compatibility Note] `zod` was upgraded to v4
- 7c9605d: [feat] Bump langchain to v1

### Patch Changes

- Updated dependencies [7c9605d]
- Updated dependencies [485e21b]
  - @sap-ai-sdk/orchestration@2.3.0
  - @sap-ai-sdk/ai-api@2.3.0
  - @sap-ai-sdk/core@2.3.0
  - @sap-ai-sdk/foundation-models@2.3.0

## 2.2.0

### Minor Changes

- 6100bca: [Compatibility Note] Remove structured output handling for deprecated gpt-4 & gpt-3 models

### Patch Changes

- Updated dependencies [6100bca]
- Updated dependencies [5225275]
- Updated dependencies [347eac1]
- Updated dependencies [58464e9]
  - @sap-ai-sdk/orchestration@2.2.0
  - @sap-ai-sdk/core@2.2.0
  - @sap-ai-sdk/ai-api@2.2.0
  - @sap-ai-sdk/foundation-models@2.2.0

## 2.1.0

### Patch Changes

- Updated dependencies [0cf7d80]
- Updated dependencies [0cf7d80]
  - @sap-ai-sdk/core@2.1.0
  - @sap-ai-sdk/orchestration@2.1.0
  - @sap-ai-sdk/ai-api@2.1.0
  - @sap-ai-sdk/foundation-models@2.1.0

## 2.0.0

### Major Changes

- 86e6370: [Compatibility Note] Major breaking changes for LangChain orchestration v2:
  - Update LangChain orchestration configuration structure to use `promptTemplating` instead of separate `llm` and `templating` properties.
  - Replace `llm.model_name` with `promptTemplating.model.name` and `llm.model_params` with `promptTemplating.model.params`.
  - The `templating.template` property is now `promptTemplating.prompt.template`.
  - Rename `inputParams` parameter to `placeholderValues` in LangChain orchestration client methods.
  - Update message response property names from `module_results` to `intermediate_results` in additional kwargs.

### Patch Changes

- 5c52cb6: [Compatibility Note] Update imports to use new API facade from foundation-models package.
  - Some generated types now need to be imported from `@sap-ai-sdk/foundation-models/internal.js` instead of `@sap-ai-sdk/foundation-models`.
  - Update to use new `AzureOpenAiChatCompletionParameters` type to replace `AzureOpenAiCreateChatCompletionRequest` which is no longer exported publicly.
- Updated dependencies [5c52cb6]
- Updated dependencies [5c52cb6]
- Updated dependencies [740ba78]
- Updated dependencies [4c00c27]
- Updated dependencies [500c0dd]
- Updated dependencies [9e1c43a]
- Updated dependencies [0a418d0]
- Updated dependencies [740ba78]
- Updated dependencies [5c52cb6]
- Updated dependencies [5c52cb6]
- Updated dependencies [5c52cb6]
- Updated dependencies [5c52cb6]
- Updated dependencies [997e8ec]
- Updated dependencies [997e8ec]
- Updated dependencies [5c52cb6]
- Updated dependencies [86e6370]
- Updated dependencies [14745de]
  - @sap-ai-sdk/orchestration@2.0.0
  - @sap-ai-sdk/foundation-models@2.0.0
  - @sap-ai-sdk/core@2.0.0
  - @sap-ai-sdk/ai-api@2.0.0

## 1.17.0

### Minor Changes

- 8bb24c3: [feat] Support `withStructuredOutput()` method in OpenAI LangChain client.

### Patch Changes

- 8d54af6: [fix] Use `isInteropZodSchema` instead of `isZodSchemaV4` in LangChain Azure OpenAI and Orchestration clients to support both Zod v3 and v4 schemas.
- Updated dependencies [fab35bc]
- Updated dependencies [225f40c]
  - @sap-ai-sdk/orchestration@1.17.0
  - @sap-ai-sdk/ai-api@1.17.0
  - @sap-ai-sdk/core@1.17.0
  - @sap-ai-sdk/foundation-models@1.17.0

## 1.16.0

### Minor Changes

- e9c19b4: [New Functionality] Support LangChain OpenAI streaming.
- 268c38e: [Fixed Issue] Retry on timeout for non-streaming requests in LangChain Orchestration client.
- e9c19b4: [Compatibility Note] Adjust content of chat result in LangChain Orchestration by removing `finish_reason`, `index`, `function_call`, `request_id` from `additional_kwargs` and adding `tool_calls` and `request_id` in `generationInfo`.`

### Patch Changes

- Updated dependencies [9a0d6f7]
- Updated dependencies [e9c19b4]
- Updated dependencies [9a0d6f7]
- Updated dependencies [9a0d6f7]
  - @sap-ai-sdk/orchestration@1.16.0
  - @sap-ai-sdk/foundation-models@1.16.0
  - @sap-ai-sdk/ai-api@1.16.0
  - @sap-ai-sdk/core@1.16.0

## 1.15.0

### Minor Changes

- 4474313: [New Functionality] Support `bindTools()` method in Orchestration LangChain client.

### Patch Changes

- Updated dependencies [5307dd0]
  - @sap-ai-sdk/core@1.15.0
  - @sap-ai-sdk/ai-api@1.15.0
  - @sap-ai-sdk/foundation-models@1.15.0
  - @sap-ai-sdk/orchestration@1.15.0

## 1.14.0

### Minor Changes

- fa1e3fe: [New Functionality] Support streaming in LangChain orchestration client.
- fa1e3fe: [New Functionality] Support `bindTools()` method in Azure OpenAI LangChain client.

### Patch Changes

- Updated dependencies [fa1e3fe]
- Updated dependencies [fa1e3fe]
- Updated dependencies [fa1e3fe]
- Updated dependencies [fa1e3fe]
- Updated dependencies [fa1e3fe]
- Updated dependencies [fa1e3fe]
- Updated dependencies [c62253f]
  - @sap-ai-sdk/orchestration@1.14.0
  - @sap-ai-sdk/ai-api@1.14.0
  - @sap-ai-sdk/core@1.14.0
  - @sap-ai-sdk/foundation-models@1.14.0

## 1.13.0

### Patch Changes

- Updated dependencies [8130838]
- Updated dependencies [a6ba3af]
  - @sap-ai-sdk/foundation-models@1.13.0
  - @sap-ai-sdk/core@1.13.0
  - @sap-ai-sdk/ai-api@1.13.0
  - @sap-ai-sdk/orchestration@1.13.0

## 1.12.0

### Minor Changes

- 5360c8c: [Compatibility Note] Use `LangchainOrchestrationModuleConfig` to type the configuration object passed to the LangChain orchestration client.

### Patch Changes

- Updated dependencies [5360c8c]
  - @sap-ai-sdk/orchestration@1.12.0
  - @sap-ai-sdk/ai-api@1.12.0
  - @sap-ai-sdk/core@1.12.0
  - @sap-ai-sdk/foundation-models@1.12.0

## 1.11.0

### Minor Changes

- 3f8bd81: [New Functionality] Support using data masking in LangChain orchestration client.
- e1f2b5a: [New Functionality] Support using content filtering in LangChain orchestration client.

### Patch Changes

- Updated dependencies [627a152]
- Updated dependencies [a8d05b0]
- Updated dependencies [264c5b0]
  - @sap-ai-sdk/core@1.11.0
  - @sap-ai-sdk/orchestration@1.11.0
  - @sap-ai-sdk/ai-api@1.11.0
  - @sap-ai-sdk/foundation-models@1.11.0

## 1.10.0

### Patch Changes

- Updated dependencies [6f28f47]
  - @sap-ai-sdk/core@1.10.0
  - @sap-ai-sdk/ai-api@1.10.0
  - @sap-ai-sdk/foundation-models@1.10.0
  - @sap-ai-sdk/orchestration@1.10.0

## 1.9.0

### Minor Changes

- a45dc06: [New Functionality] Add LangChain Orchestration client.

### Patch Changes

- Updated dependencies [bc51f59]
- Updated dependencies [bfed500]
- Updated dependencies [84175fb]
  - @sap-ai-sdk/orchestration@1.9.0
  - @sap-ai-sdk/ai-api@1.9.0
  - @sap-ai-sdk/core@1.9.0
  - @sap-ai-sdk/foundation-models@1.9.0

## 1.8.0

### Minor Changes

- cd06f2a: [Fixed Issue] Add `tool_calls` array to assistant messages only when it is not empty.

### Patch Changes

- Updated dependencies [09b0d2d]
- Updated dependencies [1731104]
  - @sap-ai-sdk/foundation-models@1.8.0
  - @sap-ai-sdk/ai-api@1.8.0
  - @sap-ai-sdk/core@1.8.0

## 1.7.0

### Minor Changes

- ccfa2eb: [Fixed Issue] Fixed the internal mapping of LangChain to Azure OpenAI and vice versa.

### Patch Changes

- @sap-ai-sdk/ai-api@1.7.0
- @sap-ai-sdk/core@1.7.0
- @sap-ai-sdk/foundation-models@1.7.0

## 1.6.0

### Patch Changes

- @sap-ai-sdk/ai-api@1.6.0
- @sap-ai-sdk/core@1.6.0
- @sap-ai-sdk/foundation-models@1.6.0

## 1.5.0

### Minor Changes

- b4a5506: [New Functionality] Add support for providing custom destination for AI Core besides using environment variable and service binding.

### Patch Changes

- Updated dependencies [b4a5506]
  - @sap-ai-sdk/foundation-models@1.5.0
  - @sap-ai-sdk/ai-api@1.5.0
  - @sap-ai-sdk/core@1.5.0

## 1.4.0

### Patch Changes

- Updated dependencies [d79cee8]
  - @sap-ai-sdk/foundation-models@1.4.0
  - @sap-ai-sdk/ai-api@1.4.0
  - @sap-ai-sdk/core@1.4.0

## 1.3.0

### Patch Changes

- Updated dependencies [91df549]
  - @sap-ai-sdk/foundation-models@1.3.0
  - @sap-ai-sdk/ai-api@1.3.0
  - @sap-ai-sdk/core@1.3.0

## 1.2.0

### Patch Changes

- 99498cd: [Fixed Issue] Fix performance issues when creating embeddings for split documents by sending all documents in one request instead of splitting it up in separate requests.
- Updated dependencies [99498cd]
- Updated dependencies [99498cd]
  - @sap-ai-sdk/foundation-models@1.2.0
  - @sap-ai-sdk/ai-api@1.2.0
  - @sap-ai-sdk/core@1.2.0

## 1.1.0

### Minor Changes

- 771f986: [Fixed Issue] Fix sending the correct resource group headers when custom resource group is set.

### Patch Changes

- 5a977da: [Fixed Issue] Fix auto completion for Azure OpenAI Embedding models.
- 506a1e4: [Fixed Issue] Fix missing and unused dependencies.
- 8cda2de: [Fixed Issue] Fix LangChain types for proper IDE auto completion.
- Updated dependencies [3cbfdc7]
- Updated dependencies [506a1e4]
- Updated dependencies [5bd2e4d]
- Updated dependencies [5bd2e4d]
- Updated dependencies [771f986]
- Updated dependencies [5bd2e4d]
  - @sap-ai-sdk/foundation-models@1.1.0
  - @sap-ai-sdk/ai-api@1.1.0
  - @sap-ai-sdk/core@1.1.0

## 1.0.0

### Major Changes

- ba9133b: [New Functionality] Support using the [LangChain](https://js.langchain.com/v0.2/docs/tutorials/) framework for consuming Azure OpenAI models from generative AI hub of SAP AI Core.

### Patch Changes

- Updated dependencies [ba9133b]
- Updated dependencies [ba9133b]
  - @sap-ai-sdk/foundation-models@1.0.0
  - @sap-ai-sdk/ai-api@1.0.0
