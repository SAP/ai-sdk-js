# @sap-ai-sdk/foundation-models

## 2.19.2

## 2.19.1

## 2.19.0

## 2.18.0

## 2.17.0

## 2.16.0

### Patch Changes

- Updated dependencies [0da56e2]
- Updated dependencies [3483acb]
- Updated dependencies [94b36e5]
- Updated dependencies [4b2c014]
  - @sap-ai-sdk/core@2.16.0
  - @sap-ai-sdk/ai-api@2.16.0

## 2.15.0

### Patch Changes

- Updated dependencies [a5407c8]
  - @sap-ai-sdk/core@2.15.0
  - @sap-ai-sdk/ai-api@2.15.0

## 2.14.0

### Patch Changes

- Updated dependencies [cca7edd]
- Updated dependencies [cca7edd]
  - @sap-ai-sdk/core@2.14.0
  - @sap-ai-sdk/ai-api@2.14.0

## 2.13.0

### Patch Changes

- Updated dependencies [11baf52]
- Updated dependencies [cb8ffe7]
- Updated dependencies [a8c9b29]
- Updated dependencies [6542a2a]
  - @sap-ai-sdk/core@2.13.0
  - @sap-ai-sdk/ai-api@2.13.0

## 2.12.0

### Minor Changes

- 0b41bea: [feat] Add `createBatchInput()` and `parseBatchOutput()` helpers for building and parsing LLM batch requests and responses.

### Patch Changes

- Updated dependencies [0f10482]
- Updated dependencies [e944aa1]
- Updated dependencies [2faf4a8]
  - @sap-ai-sdk/core@2.12.0
  - @sap-ai-sdk/ai-api@2.12.0

## 2.11.0

### Patch Changes

- Updated dependencies [c8c0e41]
- Updated dependencies [75bb9a9]
  - @sap-ai-sdk/core@2.11.0
  - @sap-ai-sdk/ai-api@2.11.0

## 2.10.0

### Minor Changes

- a722171: [compat] Support for constructing an `AzureOpenAiChatCompletionStreamResponse` without an `HttpResponse` has been deprecated, and will be removed in the next major release.
  Code directly instantiating this class should be updated to provide an `HttpResponse` object as the first parameter to allow reading from raw HTTP response.
- a722171: [feat] Add `getRequestId()` method to `AzureOpenAiChatCompletionResponse`, `AzureOpenAiChatCompletionStreamResponse` and `AzureOpenAiEmbeddingResponse`.
  The new method retrieves the request ID from the `x-aicore-request-id` response header, useful for debugging and tracking requests.
- a722171: [feat] Add `rawResponse` property to `AzureOpenAiChatCompletionStreamResponse`.
  The new property exposes the raw HTTP response for advanced use cases such as accessing response headers.

### Patch Changes

- Updated dependencies [8cb466a]
  - @sap-ai-sdk/core@2.10.0
  - @sap-ai-sdk/ai-api@2.10.0

## 2.9.0

### Patch Changes

- Updated dependencies [cd3d8ed]
  - @sap-ai-sdk/core@2.9.0
  - @sap-ai-sdk/ai-api@2.9.0

## 2.8.0

### Patch Changes

- @sap-ai-sdk/ai-api@2.8.0
- @sap-ai-sdk/core@2.8.0

## 2.7.0

### Patch Changes

- Updated dependencies [b11b00c]
- Updated dependencies [8616d5e]
- Updated dependencies [56e9c3f]
- Updated dependencies [8616d5e]
- Updated dependencies [b12626b]
- Updated dependencies [8616d5e]
  - @sap-ai-sdk/core@2.7.0
  - @sap-ai-sdk/ai-api@2.7.0

## 2.6.0

### Patch Changes

- @sap-ai-sdk/ai-api@2.6.0
- @sap-ai-sdk/core@2.6.0

## 2.5.0

### Patch Changes

- @sap-ai-sdk/ai-api@2.5.0
- @sap-ai-sdk/core@2.5.0

## 2.4.0

### Patch Changes

- Updated dependencies [2e1d2c2]
  - @sap-ai-sdk/core@2.4.0
  - @sap-ai-sdk/ai-api@2.4.0

## 2.3.0

### Patch Changes

- @sap-ai-sdk/ai-api@2.3.0
- @sap-ai-sdk/core@2.3.0

## 2.2.0

### Patch Changes

- Updated dependencies [6100bca]
- Updated dependencies [5225275]
- Updated dependencies [347eac1]
- Updated dependencies [58464e9]
  - @sap-ai-sdk/core@2.2.0
  - @sap-ai-sdk/ai-api@2.2.0

## 2.1.0

### Patch Changes

- Updated dependencies [0cf7d80]
  - @sap-ai-sdk/core@2.1.0
  - @sap-ai-sdk/ai-api@2.1.0

## 2.0.0

### Major Changes

- 4c00c27: [Compatibility Note] Change stream method parameter from `AbortController` to `AbortSignal`.
  The `stream()` method now accepts an `AbortSignal` instead of an `AbortController` as the second parameter in both Azure OpenAI and Orchestration clients.
- 5c52cb6: [Compatibility Note] Response object `data` property is renamed to `_data`.
  Use getter methods like `getContent()`, `getTokenUsage()`, `getAssistantMessage()` instead of direct data access.
- 5c52cb6: [Compatibility Note] Move generated types to internal exports while keeping frequently used types in main exports.
  - Generated types are no longer exported from `@sap-ai-sdk/foundation-models` and must be imported from `@sap-ai-sdk/foundation-models/internal.js` instead.
  - Frequently used types (`AzureOpenAiChatCompletionTool`, `AzureOpenAiFunctionObject`, `AzureOpenAiChatCompletionRequestMessage`, `AzureOpenAiChatCompletionRequestSystemMessage`, `AzureOpenAiChatCompletionRequestUserMessage`, `AzureOpenAiChatCompletionRequestAssistantMessage`, `AzureOpenAiChatCompletionRequestToolMessage`) remain available from main package exports.
  - Add new type `AzureOpenAiChatCompletionParameters` to replace `AzureOpenAiCreateChatCompletionRequest` which is no longer exported publicly.

### Minor Changes

- 5c52cb6: [New Functionality] Add `getTokenUsage()`, `getFinishReason()`, `getContent()`, `getToolCalls()`, `getRefusal()`, `getAssistantMessage()`, `findChoiceByIndex()` methods to Azure OpenAI chat completion response.

### Patch Changes

- Updated dependencies [500c0dd]
- Updated dependencies [9e1c43a]
- Updated dependencies [14745de]
  - @sap-ai-sdk/core@2.0.0
  - @sap-ai-sdk/ai-api@2.0.0

## 1.17.0

### Patch Changes

- @sap-ai-sdk/ai-api@1.17.0
- @sap-ai-sdk/core@1.17.0

## 1.16.0

### Minor Changes

- e9c19b4: [New Functionality] Support Azure OpenAI streaming with tool calls.

### Patch Changes

- @sap-ai-sdk/ai-api@1.16.0
- @sap-ai-sdk/core@1.16.0

## 1.15.0

### Patch Changes

- Updated dependencies [5307dd0]
  - @sap-ai-sdk/core@1.15.0
  - @sap-ai-sdk/ai-api@1.15.0

## 1.14.0

### Patch Changes

- @sap-ai-sdk/ai-api@1.14.0
- @sap-ai-sdk/core@1.14.0

## 1.13.0

### Patch Changes

- 8130838: [Fixed Issue] Remove incorrect error logging if finish reason is null in the streaming chunk.
- Updated dependencies [a6ba3af]
  - @sap-ai-sdk/core@1.13.0
  - @sap-ai-sdk/ai-api@1.13.0

## 1.12.0

### Patch Changes

- @sap-ai-sdk/ai-api@1.12.0
- @sap-ai-sdk/core@1.12.0

## 1.11.0

### Patch Changes

- Updated dependencies [627a152]
  - @sap-ai-sdk/core@1.11.0
  - @sap-ai-sdk/ai-api@1.11.0

## 1.10.0

### Patch Changes

- Updated dependencies [6f28f47]
  - @sap-ai-sdk/core@1.10.0
  - @sap-ai-sdk/ai-api@1.10.0

## 1.9.0

### Patch Changes

- Updated dependencies [bfed500]
  - @sap-ai-sdk/ai-api@1.9.0
  - @sap-ai-sdk/core@1.9.0

## 1.8.0

### Minor Changes

- 09b0d2d: [Fixed Issue] Consider destination when resolving deployment ids.

### Patch Changes

- Updated dependencies [09b0d2d]
- Updated dependencies [1731104]
  - @sap-ai-sdk/ai-api@1.8.0
  - @sap-ai-sdk/core@1.8.0

## 1.7.0

### Patch Changes

- @sap-ai-sdk/ai-api@1.7.0
- @sap-ai-sdk/core@1.7.0

## 1.6.0

### Patch Changes

- @sap-ai-sdk/ai-api@1.6.0
- @sap-ai-sdk/core@1.6.0

## 1.5.0

### Minor Changes

- b4a5506: [New Functionality] Add support for providing custom destination for AI Core besides using environment variable and service binding.

### Patch Changes

- Updated dependencies [b4a5506]
  - @sap-ai-sdk/ai-api@1.5.0
  - @sap-ai-sdk/core@1.5.0

## 1.4.0

### Minor Changes

- d79cee8: [New Functionality] Support streaming chat completion in the Azure OpenAI client in `foundation-models`.

### Patch Changes

- @sap-ai-sdk/ai-api@1.4.0
- @sap-ai-sdk/core@1.4.0

## 1.3.0

### Patch Changes

- 91df549: [Fixed Issue] Get choice via index by comparing the `index` property instead of using array index.
  - @sap-ai-sdk/ai-api@1.3.0
  - @sap-ai-sdk/core@1.3.0

## 1.2.0

### Minor Changes

- 99498cd: [New Functionality] Add convenience method to access all embeddings in an Azure OpenAI response (`AzureOpenAiEmbeddingResponse`).
- 99498cd: [Compatibility Note] Adjust `AzureOpenAiEmbeddingOutput` type to include multiple embedding responses as opposed to one.

### Patch Changes

- @sap-ai-sdk/ai-api@1.2.0
- @sap-ai-sdk/core@1.2.0

## 1.1.0

### Minor Changes

- 771f986: [Fixed Issue] Fix sending the correct resource group headers when custom resource group is set.

### Patch Changes

- 3cbfdc7: [Fixed Issue] Fix index-based data access in embedding response.
  Previously, the 0th index data was always returned.
- 506a1e4: [Fixed Issue] Fix missing and unused dependencies.
- Updated dependencies [506a1e4]
- Updated dependencies [5bd2e4d]
- Updated dependencies [5bd2e4d]
- Updated dependencies [771f986]
- Updated dependencies [5bd2e4d]
  - @sap-ai-sdk/ai-api@1.1.0
  - @sap-ai-sdk/core@1.1.0

## 1.0.0

### Major Changes

- ba9133b: [New Functionality] Offer an OpenAI client to consume Azure OpenAI models for chat completion and embeddings via generative AI hub of SAP AI Core.

### Patch Changes

- Updated dependencies [ba9133b]
  - @sap-ai-sdk/ai-api@1.0.0
  - @sap-ai-sdk/core@1.0.0

## 0.1.0

### Patch Changes

- Updated dependencies [4d5edc7]
  - @sap-ai-sdk/core@0.1.0
  - @sap-ai-sdk/ai-api@0.1.0
