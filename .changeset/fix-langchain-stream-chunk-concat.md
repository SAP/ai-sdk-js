---
'@sap-ai-sdk/langchain': patch
---

[fix] Fix streaming `AIMessageChunk` concatenation in `OrchestrationClient` so `intermediate_results` fields are no longer corrupted and `intermediate_failures` are not duplicated across token chunks.
Merged `intermediate_results` and `intermediate_failures` are now attached once on a trailing metadata chunk instead of on every token chunk.
Streaming `reasoning_content` deltas are now merged per block index during `concat()` and cleaned before forwarding messages back to orchestration.
