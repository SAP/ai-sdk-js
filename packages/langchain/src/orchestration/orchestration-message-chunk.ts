import { AIMessageChunk } from '@langchain/core/messages';

import type { ModuleResultsStreaming } from '@sap-ai-sdk/orchestration/internal.js';

import type { AIMessageChunkFields } from '@langchain/core/messages';

/**
 * An AI Message Chunk containing intermediate results and request ID.
 * @deprecated Since v2.20.0. The Orchestration client returns a standard {@link AIMessageChunk};
 * orchestration metadata is exposed via `additional_kwargs` (e.g. `intermediate_results`,
 * `intermediate_failures`). This class is no longer produced at runtime and will be removed in a future major version.
 */
export class OrchestrationMessageChunk extends AIMessageChunk {
  intermediate_results: ModuleResultsStreaming;
  request_id: string;
  constructor(
    fields: string | AIMessageChunkFields,
    intermediate_results: ModuleResultsStreaming,
    request_id: string
  ) {
    super(fields);
    this.intermediate_results = intermediate_results;
    this.request_id = request_id;
  }
}
