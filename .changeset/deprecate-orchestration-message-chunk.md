---
'@sap-ai-sdk/langchain': minor
---

[compat] `OrchestrationClient`'s output type is now the standard LangChain `AIMessageChunk`.
The `OrchestrationMessageChunk` class is deprecated in favor of the standard `AIMessageChunk` class.
Replace explicit `OrchestrationMessageChunk` type annotations with `AIMessageChunk`, and read orchestration metadata from `additional_kwargs` (`intermediate_results`, `intermediate_failures`) and `response_metadata.request_id`.
