# @sap-ai-sdk/core

## 2.19.2

### Patch Changes

- [fix] Reject `backoff.baseIntervalMs` and `maxIntervalMs` values above Node's maximum timer delay in `waitUntilDone`, consistent with the existing `timeoutMs` check, instead of clamping them later.

## 2.19.1

### Patch Changes

- [fix] Re-release with working CD pipeline.

## 2.19.0

### Minor Changes

- [feat] Add `waitUntilDone` and `poll` async polling helpers for long-running `202` calls, with automatic `Location` polling when `statusRequest` is omitted.

- [Improvement] Added `qwen3.8-max`, `qwen3.7-max`, `qwen3.7-plus`, `qwen3.6-plus`, `qwen3.6-flash`, `text-embedding-v4` to the available model list.
  Remove deprecated model `gemini-3.6-flash`.

## 2.18.0

## 2.17.0

### Minor Changes

- [feat] Add `gemini-3.8-flash` to the model types.

- [feat] Add `gpt-6-astra`, `gpt-6-luna`, `gpt-6.1-sol`, `gemini-3.6-flash`, and `nvidia--llama-nemotron-embed-1b` to the model types.

- [Improvement] Remove deprecated models `cohere--command-a-reasoning` (retirement date: 2026-10-30), `mistralai--mistral-medium-instruct` (retirement date: 2026-11-30) — use `mistralai--mistral-medium` instead, `gemini-2.5-flash-lite` (retirement date: 2026-10-20) — use `gemini-3.5-flash-lite` instead, `sap-rpt-1.5` (retirement date: 2026-12-31) — use `sap-rpt-1.6` instead, `sap-rpt-1.5-large` (retirement date: 2026-12-31) — use `sap-rpt-1.6-large` instead, `sap-rpt-1-small` (retirement date: 2026-12-31) — use `sap-rpt-1.6` instead and `sap-rpt-1-large` (retirement date: 2026-12-31) — use `sap-rpt-1.6-large` instead.

## 2.16.0

### Minor Changes

- 0da56e2: [feat] Add `LlmBatchModel` type for models supported in LLM batch processing.
  `BatchCreateRequest.spec.model` now uses this type for IDE autocomplete.
- 94b36e5: [Improvement] Added `mistralai--mistral-medium`, `sap-rpt-1.5`, `sap-rpt-1.5-large`, `sap-rpt-1.6`, `sap-rpt-1.6-large`, `gpt-5.6-sol`, `gpt-5.6-terra`, `gpt-5.6-luna` to the available model list.
  Remove deprecated models `gpt-4.1-nano` (retirement date: 2026-10-14), `gemini-2.5-flash` (retirement date: 2026-10-16) and `gemini-2.5-pro` (retirement date: 2026-10-16).
- 4b2c014: [feat] Add `gemini-3.5-flash-lite` to the available model list.
  Remove deprecated model `mistralai--mistral-large-instruct` (retirement date: 2026-09-30).

### Patch Changes

- 3483acb: [fix] Set the default http agent socket timeout for AI Core requests to 1201 seconds (1201000 ms).
  This overrides the Cloud SDK default of 5 seconds, which is too short for chat and streaming completions.
  The value covers the orchestration server-side maximum of 1200 seconds plus 1 second of leeway.
  Keep-alive is now disabled on these requests.
  This avoids reusing stale sockets that a load balancer may have closed during the longer timeout.
  Both settings apply only to the service-binding destination.
  You can still override them with a custom destination's `agentOptions` or `CustomRequestConfig.httpsAgent`.

## 2.15.0

### Minor Changes

- a5407c8: [feat] Add experimental OpenAI Realtime API (speech-to-speech) support for `gpt-realtime` via the `@sap-ai-sdk/openai/realtime` sub-path export.

## 2.14.0

### Minor Changes

- cca7edd: [Improvement] Add `anthropic--claude-4.5-opus`, `anthropic--claude-4.8-opus`, `gemini-3.5-flash`, `gemini-embedding` to the available model list.
- cca7edd: [feat] Add `GcpVertexAiEmbeddingModel` type with `gemini-embedding` to `@sap-ai-sdk/core`.
  Add `GcpVertexAiEmbeddingModel` to the `EmbeddingModel` union in `@sap-ai-sdk/orchestration`.

## 2.13.0

### Minor Changes

- 11baf52: [Improvement] Remove deprecated models `mistralai--mistral-small-instruct` (retirement date: not earlier than 2026-09-30) — use `mistralai--mistral-small` instead, `amazon--nova-premier` (retirement date: 2026-09-10) — use `amazon--nova-lite` (version: 2) instead, `anthropic--claude-3-haiku` (retirement date: 2026-09-10) — use `anthropic--claude-4.5-haiku` instead and `anthropic--claude-4-sonnet` (retirement date: 2026-10-14) — use `anthropic--claude-4.5-sonnet` instead.
- cb8ffe7: [Improvement] Added `gpt-5.1` to the available model list.
- a8c9b29: [Improvement] Remove deprecated models `gpt-4.1` (retirement date: 2026-10-14), `gpt-4.1-mini` (retirement date: 2026-10-14), `o3` (retirement date: 2026-10-16) and `o4-mini` (retirement date: 2026-10-16).
- 6542a2a: [feat] Add `toReadableStream()` method to `SseStream`.
  The new method converts the asynchronous iterable stream to a pull-based `ReadableStream` of newline-delimited JSON, enabling composable transformations via the Web Streams API `pipeThrough()` pattern with native flow control.

## 2.12.0

### Minor Changes

- 0f10482: [feat] Add `AzureOpenAiResponsesModel` type for Azure OpenAI models that exclusively support the Responses API.
- e944aa1: [Improvement] Added `gpt-5.5` to the available model list.
  Remove retired model `anthropic--claude-4-opus` — use `anthropic--claude-4.7-opus` instead.
  Remove deprecated model `o3-mini` (retirement date: 2026-08-02).

### Patch Changes

- 2faf4a8: [fix] Improve error message when server sends a non-JSON response during streaming.

## 2.11.0

### Minor Changes

- c8c0e41: [Improvement] Add `gpt-5.4`, `gpt-5.4-nano` to the available model list.
  Remove deprecated model `o1` (retirement date: 2026-06-18).
- 75bb9a9: [Improvement] Added `mistralai--mistral-small`, `anthropic--claude-4.7-opus`, `gemini-3.1-flash-lite` to the available model list.

## 2.10.0

### Minor Changes

- 8cb466a: [Improvement] Remove deprecated models `amazon--titan-embed-image` and `anthropic--claude-4.5-opus`.

## 2.9.0

### Minor Changes

- cd3d8ed: [Improvement] Add `gpt-5.2`, `anthropic--claude-4.5-opus`, `anthropic--claude-4.6-opus`, `anthropic--claude-4.6-sonnet` and `amazon-titan-embed-image` to the available model list.
  Removed deprecated `gpt-4o` model.

## 2.8.0

## 2.7.0

### Minor Changes

- b12626b: [compat] Remove deprecated and retired models from model list.
  Remove retired model `anthropic--claude-3-sonnet` from model list, use suggested replacement `anthropic--claude-4.5-sonnet` instead.
  Remove retired model `anthropic--claude-3-opus` from model list.
  Remove deprecated model `gpt-4o-mini`, use suggested replacement `gpt-5-mini` instead.
  Remove deprecated models `anthropic--claude-3.5-sonnet` and `anthropic--claude-3.7-sonnet`.

### Patch Changes

- b11b00c: [feat] Advertise AbortSignal support for HTTP request cancellation.
  This change adds typings, documentation and examples for using AbortSignal with the HTTP client to enable request cancellation.
- 56e9c3f: [Improvement] Combine 'ai-client-type' headers if a custom 'ai-client-type' header is set.

## 2.6.0

## 2.5.0

## 2.4.0

### Minor Changes

- 2e1d2c2: [Improvement] Added `anthropic--claude-4.5-sonnet` , `anthropic--claude-4.5-haiku` , `gemini-2.5-flash-lite` and `sap-abap-1` to the available model list.
  Removed deprecated models `gemini-2.0-flash` and `gemini-2.0-flash-lite` scheduled for retirement.

## 2.3.0

## 2.2.0

### Minor Changes

- 6100bca: [Improvement] Add `cohere--command-a-reasoning`, `mistralai--mistral-medium-instruct` and perplexity-ai `sonar` and `sonar-pro` to model list
- 347eac1: [New Functionality] Introduce orchestration embedding client for consuming embedding feature of the orchestration service.

### Patch Changes

- 5225275: [Fixed Issue] Replace active logging during streaming with error throwing to avoid logging the response payload.

## 2.1.0

### Minor Changes

- 0cf7d80: [Improvement] Remove `alephalpha-pharia-1-7b-control` and `deepseek-ai--deepseek-r1` from available model list.

## 2.0.0

### Minor Changes

- 500c0dd: [Improvement] Add `gpt-5`,`gpt-5-mini` and `gpt-5-nano` to and remove `gemini-1.5-flash`, `gemini-1.5-pro` and `ibm--granite-13b-chat` from the available model list.

### Patch Changes

- 9e1c43a: [Improvement] Add `anthropic--claude-4-opus`, `anthropic--claude-4-sonnet`, `amazon--nova-premier`, `gemini-2.5-flash` and `gemini-2.5-pro` to and remove `mistralai--mixtral-8x7b-instruct-v01`, `meta--llama3.1-70b-instruct`, `nvidia--llama-3.2-nv-embedqa-1b`, `amazon--titan-embed-text`, `gpt-4`, `amazon--titan-text-express` and `amazon--titan-text-lite` from the available model list.

## 1.17.0

## 1.16.0

## 1.15.0

### Minor Changes

- 5307dd0: [Improvement] Add `o3`, `gpt-4.1`, `gpt-4.1-mini`, `gpt-4.1-nano`, `o4-mini` and `mistralai--mistral-small-instruct` to available model list.

## 1.14.0

## 1.13.0

### Minor Changes

- a6ba3af: [Improvement] Add `gemini-2.0-flash`, `gemini-2.0-flash-lite`, `anthropic--claude-3.7-sonnet` and `deepseek-ai--deepseek-r1` to and remove `gemini-1.0-pro` from the available model list.

## 1.12.0

## 1.11.0

### Minor Changes

- 627a152: [Compatibility Note] Removed deprecated models: - `text-embedding-ada-002`, use `text-embedding-3-small` or `text-embedding-3-large` instead. - `meta--llama3-70b-instruct`, use `meta--llama3.1-70b-instruct` instead. - `gpt-35-turbo`, use `gpt-4o-mini` instead. - `gpt-35-turbo-16k`, use `gpt-4o-mini` instead. - `gpt-4-32k`, use `gpt-4o` instead.

## 1.10.0

### Minor Changes

- 6f28f47: [Improvement] Add `o1`, `o3-mini` and `alephalpha-pharia-1-7b-control` to the available model list.

## 1.9.0

### Patch Changes

- bfed500: [Fixed Issue] Add missing cause in the error object for failing HTTP requests by using `ErrorWithCause`, providing more context for debugging.

  [Compatibility Note] Due to the introduction of `ErrorWithCause`, `AxiosError` is now wrapped inside the `cause` property.
  For example, use `error.cause.response.data` instead of `error.response.data` to access the error response from the server.

## 1.8.0

## 1.7.0

## 1.6.0

## 1.5.0

### Minor Changes

- b4a5506: [New Functionality] Add support for providing custom destination for AI Core besides using environment variable and service binding.

## 1.4.0

## 1.3.0

## 1.2.0

## 1.1.0

### Minor Changes

- 771f986: [Fixed Issue] Fix sending the correct resource group headers when custom resource group is set.

### Patch Changes

- 506a1e4: [Fixed Issue] Fix missing and unused dependencies.

## 1.0.0

## 0.1.0
