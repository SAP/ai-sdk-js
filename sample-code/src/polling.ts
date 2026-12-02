import {
  contextRegistryStatus,
  DataDestinationsApi
} from '@sap-ai-sdk/context-registry';
import { waitUntilDone } from '@sap-ai-sdk/core';
import { PipelinesApi, VectorApi } from '@sap-ai-sdk/document-grounding';

import type {
  CreateDataDestination,
  GetDataDestination
} from '@sap-ai-sdk/context-registry';
import type { PollStatus } from '@sap-ai-sdk/core';
import type {
  CollectionCreatedResponse,
  CollectionPendingResponse,
  CollectionRequest,
  GetPipelineExecutionById,
  ManualPipelineTrigger
} from '@sap-ai-sdk/document-grounding';

// Replace with your own resource group; 'ai-sdk-js-e2e' is this repo's test group.
const headers = { 'AI-Resource-Group': 'ai-sdk-js-e2e' };

type CollectionStatus = CollectionCreatedResponse | CollectionPendingResponse;

/**
 * Create a vector collection and wait until it is ready.
 *
 * The collection id is server-assigned, so `statusRequest` is omitted: the engine polls the
 * `202` `Location` header automatically. The resource group travels on `requestConfig.headers`
 * because there is no status builder to carry it.
 * @param body - The collection to create.
 * @returns The created collection status.
 */
export async function createCollectionAndWait(
  body: CollectionRequest
): Promise<CollectionStatus> {
  return waitUntilDone<CollectionStatus>(
    VectorApi.createCollection(body, headers),
    {
      requestConfig: { headers: { ...headers } },
      checkStatus: status => ('collectionURL' in status ? 'done' : 'pending')
    }
  );
}

const PIPELINE_FAILURES = new Set([
  'TIMEOUT',
  'CREATION_FAILED',
  'DELETION_FAILED'
]);

/**
 * Trigger a grounding pipeline and wait until the triggered execution finishes.
 *
 * `statusRequest` is omitted, so polling follows the `202` `Location` of the run that was just
 * triggered rather than pipeline-wide status. `FINISHEDWITHERRORS` completes (the caller inspects
 * the returned status for partial success).
 * @param body - The pipeline trigger payload.
 * @returns The terminal pipeline execution status.
 */
export async function runPipelineAndWait(
  body: ManualPipelineTrigger
): Promise<GetPipelineExecutionById> {
  return waitUntilDone<GetPipelineExecutionById>(
    PipelinesApi.manualTriggerPipeline(body, headers),
    {
      requestConfig: { headers: { ...headers } },
      checkStatus: (status): PollStatus => {
        if (
          status.status === 'FINISHED' ||
          status.status === 'FINISHEDWITHERRORS'
        ) {
          return 'done';
        }
        if (status.status && PIPELINE_FAILURES.has(status.status)) {
          return { failed: String(status.status) };
        }
        return 'pending';
      }
    }
  );
}

/**
 * Create (or update) a data destination and wait until it is active.
 *
 * The caller already knows the destination name, so the status request is passed directly, and
 * the shared `contextRegistryStatus` preset handles the ACTIVE/ERROR lifecycle.
 * @param name - The data destination name.
 * @param body - The data destination to create.
 * @returns The data destination in its final state.
 */
export async function createDataDestinationAndWait(
  name: string,
  body: CreateDataDestination
): Promise<GetDataDestination> {
  return waitUntilDone<GetDataDestination>(
    DataDestinationsApi.createUpdateDataDestination(name, body, headers),
    {
      statusRequest: DataDestinationsApi.getDataDestinationByName(
        name,
        headers
      ),
      checkStatus: contextRegistryStatus
    }
  );
}

/**
 * Delete a data destination and wait until it is gone (the status read returns a `404`).
 *
 * With `notFound: 'resolve'` and no success state, `checkStatus` is omitted — it defaults to
 * `() => 'pending'`, so the `404` is the only terminal state.
 * @param name - The data destination name.
 */
export async function deleteDataDestinationAndWait(
  name: string
): Promise<void> {
  await waitUntilDone<GetDataDestination>(
    DataDestinationsApi.deleteDataDestinationByName(name, headers),
    {
      statusRequest: DataDestinationsApi.getDataDestinationByName(
        name,
        headers
      ),
      notFound: 'resolve'
    }
  );
}
