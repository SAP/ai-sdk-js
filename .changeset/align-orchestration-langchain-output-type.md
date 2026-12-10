---
'@sap-ai-sdk/langchain': minor
---

[Improvement] Align `OrchestrationClient`'s output type with the standard LangChain `AIMessageChunk` (the `BaseChatModel` default), instead of the never-instantiated `OrchestrationMessageChunk`, and expose orchestration `intermediate_failures` through `additional_kwargs` for both non-streaming and streaming responses (alongside the existing `intermediate_results`).
The unused internal `OrchestrationMessage` class is removed.
The public `OrchestrationMessageChunk` is deprecated in favor of `AIMessageChunk`; it remains exported for backward compatibility and will be removed in a future major version.
Existing metadata access via `message.additional_kwargs` is unchanged.
Note: code that explicitly annotated a value as `OrchestrationMessageChunk`, or read `intermediate_results` / `request_id` as direct message properties (which were never populated at runtime), must switch to `AIMessageChunk` and read this metadata via `additional_kwargs`.
