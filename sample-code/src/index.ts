// exported for e2e tests
export {
  chatCompletion,
  chatCompletionResilient,
  computeEmbedding,
  chatCompletionWithDestination,
  chatCompletionWithFunctionCall
} from './foundation-models/azure-openai.ts';
export {
  orchestrationChatCompletion,
  orchestrationChatCompletionResilient,
  orchestrationTemplating,
  orchestrationPromptRegistry,
  orchestrationCompletionPromptRegistryScoped,
  orchestrationInputFiltering,
  orchestrationOutputFiltering,
  orchestrationGraniteGuardianFiltering,
  orchestrationRequestConfig,
  orchestrationCompletionMasking,
  orchestrationMaskGroundingInput,
  orchestrationFromJson,
  orchestrationGrounding,
  orchestrationChatCompletionImage,
  orchestrationChatCompletionFile,
  orchestrationChatCompletionCsvFile,
  orchestrationChatCompletionDocxFile,
  orchestrationChatCompletionMp3File,
  orchestrationResponseFormat,
  chatCompletionStreamWithJsonModuleConfig,
  chatCompletionStream,
  orchestrationMessageHistoryWithToolCalling,
  orchestrationTranslation,
  orchestrationEmbeddingWithMasking,
  OrchestrationConfigRef,
  orchestrationWithFallbackConfigs,
  orchestrationSonarWithCitations,
  orchestrationSonarStreamWithCitations,
  orchestrationStreamWithFallbackConfigs,
  orchestrationReasoningContent,
  orchestrationReasoningContentStream,
  orchestrationQwenChatCompletion,
  orchestrationQwenResponseFormat,
  orchestrationQwenWithToolCalling
} from './orchestration.ts';
export {
  invoke,
  invokeWithStructuredOutputJsonSchema,
  invokeWithStructuredOutputToolCalling,
  invokeChain,
  invokeRagChain
} from './langchain-azure-openai.ts';
export {
  invokeChain as orchestrationInvokeChain,
  invokeChainWithFallbackConfigs as orchestrationInvokeChainWithFallbackConfigs,
  invokeLangGraphChain,
  invokeDynamicModelAgent,
  invokePromptCachingAgent,
  invokeLangGraphChainStream,
  invokeWithStructuredOutput as orchestrationInvokeWithStructuredOutput,
  streamChain,
  streamChainWithFallbackConfigs as orchestrationStreamChainWithFallbackConfigs
} from './langchain-orchestration.ts';
export {
  getDeployments,
  getDeploymentsWithDestination,
  createDeployment,
  stopDeployments,
  deleteDeployments
} from './ai-api/deployment-api.ts';
export { getScenarios, getModelsInScenario } from './ai-api/scenario-api.ts';

export {
  createCollection,
  createDocumentsWithTimestamp,
  deleteCollection,
  getPipelineStatus
} from './document-grounding.ts';

export {
  createCollectionAndWait,
  runPipelineAndWait,
  createDataDestinationAndWait,
  deleteDataDestinationAndWait
} from './polling.ts';

export {
  createPromptTemplate,
  deletePromptTemplate
} from './prompt-registry.ts';

export {
  predictWithSchema,
  predictAutomaticParsing,
  predictParquetFile,
  predictParquetBlob,
  predictWithSchemaCompressed,
  predictWithSchemaResilient,
  predictWithTopK
} from './rpt.ts';

export {
  predictClassification,
  predictRegression,
  predictRegressionQuantiles,
  predictFiles,
  predictResilient,
  predictWithStringFeatures,
  stringFeaturesData
} from './tabpfn.ts';

export {
  listBatches,
  createBatch,
  getBatchById,
  getBatchStatus,
  cancelBatch,
  deleteBatch,
  downloadBatchOutput,
  uploadBatchInput,
  deleteFile
} from './llm-batch.ts';

export {
  chatCompletion as openAiChatCompletion,
  chatCompletionStream as openAiChatCompletionStream,
  chatCompletionParse as openAiChatCompletionParse,
  computeEmbedding as openAiComputeEmbedding,
  chatCompletionPerRequestModel as openAiChatCompletionPerRequestModel,
  responsesApi,
  responsesApiStream,
  responsesApiParse,
  responsesApiStateful,
  responsesApiMultiTurn
} from './openai.ts';

export {
  createMessage as anthropicMessages,
  streamMessage as anthropicMessagesStream,
  createHaikuMessageWithThinking as anthropicHaikuThinking,
  createHaikuStructuredMessage as anthropicHaikuStructuredOutput,
  createHaikuToolUseMessages as anthropicHaikuToolUse,
  runHaikuToolRunner as anthropicHaikuToolRunner,
  createHaikuCachedMessages as anthropicHaikuPromptCaching
} from './anthropic.ts';

export {
  listDataDestinations,
  createTabularArtifact,
  deleteTabularArtifact,
  getOrCreateScenarioConfiguration,
  predictWithScenarioContext,
  predictWithInlineContext
} from './tabular-orchestration.ts';

export {
  realtimeTextToAudio,
  realtimeAudioToAudio,
  realtimeWithToolCalling,
  loadRealtimeInputPcm,
  pcm16ToWav,
  realtimeSampleRate
} from './openai-realtime.ts';
export type {
  RealtimeAudioResult,
  RealtimeToolCallResult
} from './openai-realtime.ts';
