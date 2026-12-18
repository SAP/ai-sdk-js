/* oxlint-disable no-console */

import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import {
  getFoundationModelDeploymentId,
  filterFoundationModelsNonDeprecated,
  getFoundationModelLatestVersions,
  type AiDeploymentStatus
} from '@sap-ai-sdk/ai-api';
import { OrchestrationClient } from '@sap-ai-sdk/orchestration';

import express from 'express';

import {
  getDeployments,
  getDeploymentsWithDestination,
  createDeployment,
  stopDeployments,
  deleteDeployments
} from './ai-api/deployment-api.ts';
import {
  getScenarios,
  getModelsInScenario,
  getAllAvailableModels
} from './ai-api/scenario-api.ts';
import {
  createCollection,
  createDocumentsWithTimestamp,
  deleteCollection,
  retrieveDocuments
} from './document-grounding.ts';
import {
  chatCompletion,
  chatCompletionStream as azureChatCompletionStream,
  chatCompletionWithDestination,
  computeEmbedding,
  chatCompletionWithFunctionCall
} from './foundation-models/azure-openai.ts';
import {
  invokeChain,
  invokeRagChain,
  invoke,
  invokeToolChain,
  streamChain,
  invokeWithStructuredOutputJsonSchema,
  invokeReasoningWithMaxTokens
} from './langchain-azure-openai.ts';
import {
  embedQueryOpenAi,
  invokeChatOpenAi,
  invokeChatOpenAiAgent,
  invokeChatOpenAiReasoning,
  invokeChatOpenAiResponses,
  invokeChatOpenAiStructuredOutput,
  streamChatOpenAi
} from './langchain-openai.ts';
import {
  invokeChain as invokeChainOrchestration,
  invokeChainWithInputFilter as invokeChainWithInputFilterOrchestration,
  invokeChainWithOutputFilter as invokeChainWithOutputFilterOrchestration,
  invokeLangGraphChain as invokeLangGraphChainOrchestration,
  invokeChainWithMasking,
  invokeToolChain as invokeToolChainOrchestration,
  streamChain as streamChainOrchestration,
  invokeMcpToolChain as invokeMcpToolChainOrchestration,
  invokeWithStructuredOutput as orchestrationInvokeWithStructuredOutput,
  invokeDynamicModelAgent,
  invokePromptCachingAgent,
  invokeReasoningMultiTurn as invokeReasoningMultiTurnOrchestration,
  invokeReasoningStreamMultiTurn as invokeReasoningStreamMultiTurnOrchestration,
  streamReasoningOrchestration
} from './langchain-orchestration.ts';
import {
  listBatches,
  createBatch,
  getBatchById,
  getBatchStatus,
  cancelBatch,
  deleteBatch
} from './llm-batch.ts';
import { attachRealtimeWs } from './openai-realtime-ws.ts';
import {
  chatCompletion as openAiSdkChatCompletion,
  chatCompletionStream as openAiSdkChatCompletionStream,
  chatCompletionParse as openAiSdkChatCompletionParse,
  computeEmbedding as openAiSdkComputeEmbedding,
  responsesApi,
  responsesApiStream,
  responsesApiParse,
  responsesApiStateful,
  responsesApiMultiTurn,
  chatCompletionPerRequestModel
} from './openai.ts';
import {
  orchestrationChatCompletion,
  orchestrationTemplating,
  orchestrationInputFiltering,
  orchestrationOutputFiltering,
  orchestrationRequestConfig,
  chatCompletionStream as orchestrationChatCompletionStream,
  orchestrationFromJson,
  orchestrationGrounding,
  orchestrationChatCompletionImage,
  orchestrationChatCompletionFile,
  chatCompletionStreamWithJsonModuleConfig as orchestrationChatCompletionStreamWithJsonModuleConfig,
  orchestrationMaskGroundingInput,
  orchestrationPromptRegistry,
  OrchestrationConfigRef,
  orchestrationMessageHistory,
  orchestrationResponseFormat,
  orchestrationTranslation,
  orchestrationEmbeddingWithMasking,
  orchestrationSapAbapChatCompletion,
  orchestrationWithFallbackConfigs,
  orchestrationSonarWithCitations,
  orchestrationCacheControl,
  orchestrationReasoningContent,
  orchestrationReasoningContentStream,
  chatCompletionStreamWithTools
} from './orchestration.ts';
import {
  createPromptTemplate,
  deletePromptTemplate
} from './prompt-registry.ts';
import {
  predictAutomaticParsing,
  predictWithSchema,
  predictWithSchemaCompressed,
  predictWithSchemaResilient,
  predictParquetBlob,
  predictParquetFile,
  predictColumnarFormat,
  predictWithExplanations,
  predictRegressionWithConfidenceIntervals,
  predictWithTopK
} from './rpt.ts';
import {
  predictClassification,
  predictWithStringFeatures,
  stringFeaturesData
} from './tabpfn.ts';
import {
  predictWithScenarioContext,
  predictWithInlineContext
} from './tabular-orchestration.ts';

import type { RetrievalPerFilterSearchResult } from '@sap-ai-sdk/document-grounding';
import type {
  OrchestrationEmbeddingResponse,
  OrchestrationResponse,
  ChatModel,
  ReasoningBlock
} from '@sap-ai-sdk/orchestration';

import type { AIMessageChunk } from '@langchain/core/messages';

const app = express();
const port = Number(process.env.PORT ?? 8080);

const server = app.listen(port, () => {
  const address = server.address();
  if (address && typeof address !== 'string') {
    console.log(`Server running at http://localhost:${address.port}`);
  }
});

server.on('error', (error: Error) => {
  console.error(`Failed to start server on port ${port}`, error);
  process.exit(1);
});

attachRealtimeWs(server);

app.post(
  '/openai-realtime/transcribe',
  express.raw({ type: 'audio/wav', limit: '10mb' }),
  async (req, res) => {
    const id = req.query.id as string | undefined;
    try {
      const wavBase64 = (req.body as Buffer).toString('base64');
      const fileData = `data:audio/wav;base64,${wavBase64}`;
      const orchestrationClient = new OrchestrationClient({
        promptTemplating: { model: { name: 'gemini-3.8-flash' } }
      });
      const result = await orchestrationClient.chatCompletion({
        messages: [
          {
            role: 'user',
            content: [
              {
                type: 'text',
                text: 'Transcribe the spoken words in the audio exactly as heard.\n- If the audio contains silence or no detectable sound, output exactly: [Silence]\n- If the audio contains music without speech, output exactly: [Music]\n- Otherwise return only the transcript with no additional commentary.'
              },
              {
                type: 'file',
                file: { file_data: fileData, filename: 'speech.wav' }
              }
            ]
          }
        ]
      });
      res.json({ id, text: result.getContent() ?? '' });
    } catch (error: any) {
      sendError(res, error);
    }
  }
);

app.get('/openai-realtime', async (_req, res) => {
  const html = await readFile(
    join(import.meta.dirname, 'openai-realtime-spa.html'),
    'utf8'
  );
  res.header('Content-Type', 'text/html').send(html);
});

app.get('/img/ai-sdk-logo.svg', async (_req, res) => {
  const svg = await readFile(
    join(import.meta.dirname, '..', 'img', 'ai-sdk-logo.svg')
  );
  res.header('Content-Type', 'image/svg+xml').send(svg);
});

app.get(['/', '/health'], (req, res) => {
  res.send('Hello World! 🌍<br><a href="/openai-realtime">Realtime Demo</a>');
});

function sendError(res: any, error: any, send: boolean = true) {
  console.error(error.stack);
  if (send) {
    res
      .status(error.cause?.status ?? 500)
      .send(error.cause?.response?.data ?? error.message);
  }
}

/* AI API */
app.get('/ai-api/deployments', async (req, res) => {
  try {
    res.send(
      await getDeployments('default', req.query.status as AiDeploymentStatus)
    );
  } catch (error: any) {
    sendError(res, error);
  }
});

app.get('/ai-api/deployments-with-destination', async (req, res) => {
  try {
    res.send(
      await getDeploymentsWithDestination(
        'default',
        req.query.status as AiDeploymentStatus
      )
    );
  } catch (error: any) {
    sendError(res, error);
  }
});

app.post('/ai-api/deployment/create', express.json(), async (req, res) => {
  try {
    res.send(await createDeployment(req.body.configurationId, 'default'));
  } catch (error: any) {
    sendError(res, error);
  }
});

app.patch('/ai-api/deployment/batch-stop', express.json(), async (req, res) => {
  try {
    res.send(await stopDeployments(req.body.configurationId, 'default'));
  } catch (error: any) {
    sendError(res, error);
  }
});

app.delete(
  '/ai-api/deployment/batch-delete',
  express.json(),
  async (req, res) => {
    try {
      res.send(await deleteDeployments('default'));
    } catch (error: any) {
      sendError(res, error);
    }
  }
);

app.get('/ai-api/scenarios', async (req, res) => {
  try {
    res.send(await getScenarios('default'));
  } catch (error: any) {
    sendError(res, error);
  }
});

app.get('/ai-api/models', async (req, res) => {
  try {
    res.send(await getModelsInScenario('foundation-models', 'default'));
  } catch (error: any) {
    sendError(res, error);
  }
});

app.get('/ai-api/models/discovery', async (req, res) => {
  try {
    let models = await getAllAvailableModels();
    const { capability, latestOnly, activeOnly } = req.query;

    if (typeof capability === 'string') {
      models = models.filter(model =>
        model.versions.some(
          v => !v.deprecated && v.capabilities?.includes(capability)
        )
      );
    }
    if (activeOnly === 'true') {
      models = filterFoundationModelsNonDeprecated(models);
    }
    if (latestOnly === 'true') {
      res.send(getFoundationModelLatestVersions(models));
      return;
    }
    res.send(models);
  } catch (error: any) {
    sendError(res, error);
  }
});

app.get('/ai-api/deployment-id', async (req, res) => {
  try {
    res.send(await getFoundationModelDeploymentId('gpt-5.4', 'azure-openai'));
  } catch (error: any) {
    sendError(res, error);
  }
});

/* Foundation Models (Azure OpenAI) */
app.get('/azure-openai/chat-completion', async (req, res) => {
  try {
    const response = await chatCompletion();
    res.header('Content-Type', 'text/plain').send(response.getContent());
  } catch (error: any) {
    sendError(res, error);
  }
});

app.get('/azure-openai/chat-completion-with-destination', async (req, res) => {
  try {
    const response = await chatCompletionWithDestination();
    res.header('Content-Type', 'text/plain').send(response.getContent());
  } catch (error: any) {
    sendError(res, error);
  }
});

app.get('/azure-openai/chat-completion-stream', async (req, res) => {
  const controller = new AbortController();
  try {
    const response = await azureChatCompletionStream(controller.signal);

    // Set headers for event stream.
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    let connectionAlive = true;

    // Abort the stream if the client connection is closed.
    res.on('close', () => {
      controller.abort();
      connectionAlive = false;
      res.end();
    });

    // Stream the delta content.
    for await (const chunk of response.stream.toContentStream()) {
      if (!connectionAlive) {
        break;
      }
      res.write(chunk);
    }

    // Write the finish reason and token usage after the stream ends.
    if (connectionAlive) {
      const finishReason = response.getFinishReason();
      const tokenUsage = response.getTokenUsage()!;
      res.write('\n\n---------------------------\n');
      res.write(`Finish reason: ${finishReason}\n`);
      res.write('Token usage:\n');
      res.write(`  - Completion tokens: ${tokenUsage.completion_tokens}\n`);
      res.write(`  - Prompt tokens: ${tokenUsage.prompt_tokens}\n`);
      res.write(`  - Total tokens: ${tokenUsage.total_tokens}\n`);
    }
  } catch (error: any) {
    sendError(res, error, false);
  } finally {
    res.end();
  }
});

app.get('/azure-openai/embedding', async (req, res) => {
  try {
    const response = await computeEmbedding();

    if (!response.getEmbedding()?.length) {
      res.status(500).send('No embedding vector returned.');
    } else {
      res.send('Number crunching success, got a nice vector.');
    }
  } catch (error: any) {
    sendError(res, error);
  }
});

app.get('/azure-openai/invoke-tool-chain', async (req, res) => {
  try {
    const response = await chatCompletionWithFunctionCall();
    res.header('Content-Type', 'text/plain').send(response.getContent());
  } catch (error: any) {
    sendError(res, error);
  }
});

/* Foundation Models (Azure OpenAI via openai SDK) */
app.get('/openai/chat-completion', async (req, res) => {
  try {
    res
      .header('Content-Type', 'text/plain')
      .send(await openAiSdkChatCompletion());
  } catch (error: any) {
    sendError(res, error);
  }
});

app.get('/openai/chat-completion-stream', async (req, res) => {
  try {
    const stream = await openAiSdkChatCompletionStream();

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    let connectionAlive = true;
    res.on('close', () => {
      connectionAlive = false;
      res.end();
    });

    for await (const chunk of stream) {
      if (!connectionAlive) {
        break;
      }
      res.write(chunk.choices[0]?.delta?.content ?? '');
    }
  } catch (error: any) {
    sendError(res, error, false);
  } finally {
    res.end();
  }
});

app.get('/openai/chat-completion-parse', async (req, res) => {
  try {
    res
      .header('Content-Type', 'text/plain')
      .send(await openAiSdkChatCompletionParse());
  } catch (error: any) {
    sendError(res, error);
  }
});

app.get('/openai/chat-completion-per-request-model', async (req, res) => {
  try {
    res
      .header('Content-Type', 'text/plain')
      .send(await chatCompletionPerRequestModel());
  } catch (error: any) {
    sendError(res, error);
  }
});

app.get('/openai/embedding', async (req, res) => {
  try {
    const embedding = await openAiSdkComputeEmbedding();
    res
      .header('Content-Type', 'text/plain')
      .send(`Got embedding vector with ${embedding.length} dimensions.`);
  } catch (error: any) {
    sendError(res, error);
  }
});

app.get('/openai/responses', async (req, res) => {
  try {
    res.header('Content-Type', 'text/plain').send(await responsesApi());
  } catch (error: any) {
    sendError(res, error);
  }
});

app.get('/openai/responses-stream', async (req, res) => {
  try {
    const stream = await responsesApiStream();

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    let connectionAlive = true;
    res.on('close', () => {
      connectionAlive = false;
      res.end();
    });

    for await (const event of stream) {
      if (!connectionAlive) {
        break;
      }
      if (event.type === 'response.output_text.delta') {
        res.write(event.delta);
      }
    }
  } catch (error: any) {
    sendError(res, error, false);
  } finally {
    res.end();
  }
});

app.get('/openai/responses-parse', async (req, res) => {
  try {
    res.header('Content-Type', 'text/plain').send(await responsesApiParse());
  } catch (error: any) {
    sendError(res, error);
  }
});

app.get('/openai/responses-stateful', async (req, res) => {
  try {
    res.header('Content-Type', 'text/plain').send(await responsesApiStateful());
  } catch (error: any) {
    sendError(res, error);
  }
});

app.get('/openai/responses-multi-turn', async (req, res) => {
  try {
    res
      .header('Content-Type', 'text/plain')
      .send(await responsesApiMultiTurn());
  } catch (error: any) {
    sendError(res, error);
  }
});

/* Orchestration */
app.get('/orchestration/:sampleCase', async (req, res) => {
  const sampleCase = req.params.sampleCase;

  if (sampleCase === 'file') {
    const fileType = req.query.type as 'pdf' | 'csv' | 'docx' | 'mp3';
    const model = req.query.model as string | undefined;
    try {
      const result = await orchestrationChatCompletionFile(fileType, { model });
      res.header('Content-Type', 'text/plain').send(result.getContent());
    } catch (error: any) {
      sendError(res, error);
    }
    return;
  }

  const testCase =
    {
      simple: orchestrationChatCompletion,
      template: orchestrationTemplating,
      templateRef: orchestrationPromptRegistry,
      configReference: OrchestrationConfigRef,
      messageHistory: orchestrationMessageHistory,
      inputFiltering: orchestrationInputFiltering,
      outputFiltering: orchestrationOutputFiltering,
      requestConfig: orchestrationRequestConfig,
      fromJson: orchestrationFromJson,
      image: orchestrationChatCompletionImage,
      responseFormat: orchestrationResponseFormat,
      maskGroundingInput: orchestrationMaskGroundingInput,
      translation: orchestrationTranslation,
      embeddingWithMasking: orchestrationEmbeddingWithMasking,
      sapAbap: orchestrationSapAbapChatCompletion,
      fallbackModules: orchestrationWithFallbackConfigs,
      sonarWithCitations: orchestrationSonarWithCitations,
      cacheControl: orchestrationCacheControl,
      reasoningContent: orchestrationReasoningContent
    }[sampleCase] || orchestrationChatCompletion;

  try {
    const result = await testCase();
    if (sampleCase === 'inputFiltering') {
      res
        .header('Content-Type', 'text/plain')
        .send(
          `Input filter applied successfully with response:\n${JSON.stringify(result, null, 2)}`
        );
    } else if (sampleCase === 'outputFiltering') {
      res
        .header('Content-Type', 'text/plain')
        .send(
          `Output filter applied successfully with threshold results:\n${JSON.stringify((result as OrchestrationResponse).getIntermediateResults().output_filtering!.data!, null, 2)}`
        );
    } else if (sampleCase === 'responseFormat') {
      res
        .header('Content-Type', 'text/plain')
        .send(
          `Response format applied successfully with response:\n${JSON.stringify(result, null, 2)}`
        );
    } else if (sampleCase === 'embeddingWithMasking') {
      const embeddingResult = result as OrchestrationEmbeddingResponse;
      const embedding = embeddingResult
        .getEmbeddings()
        .map(item => item.embedding);
      res
        .header('Content-Type', 'text/plain')
        .send(
          `Embedding with masking applied successfully:${JSON.stringify(embeddingResult.getIntermediateResults()?.input_masking?.data, null, 2)}\nEmbeddings: ${JSON.stringify(embedding)}\nUsage - Prompt tokens: ${embeddingResult.getTokenUsage()?.prompt_tokens ?? ''}\nUsage - Total tokens: ${embeddingResult.getTokenUsage()?.total_tokens ?? ''}`
        );
    } else if (sampleCase === 'fallbackModules') {
      const intermediateFailures = (
        result as OrchestrationResponse
      ).getIntermediateFailures();
      const content = (result as OrchestrationResponse).getContent();
      res
        .header('Content-Type', 'text/plain')
        .send(
          `Fallback modules executed successfully.\nIntermediate Failures: ${JSON.stringify(intermediateFailures, null, 2)}\nFinal Content: ${content}`
        );
    } else if (sampleCase === 'sonarWithCitations') {
      const sonarResult = result as OrchestrationResponse;
      const content = sonarResult.getContent();
      const citations = sonarResult.getCitations();
      let response = `Response: ${content}\n\n`;
      if (citations?.length) {
        response += 'Citations:\n';
        response +=
          citations
            .map(
              citation =>
                `  [${citation.ref_id ?? ''}] ${citation.title}: ${citation.url}`
            )
            .join('\n') + '\n';
      } else {
        response += 'No citations found in the response.\n';
      }
      res.header('Content-Type', 'text/plain').send(response);
    } else if (sampleCase === 'cacheControl') {
      const [first, second] = result as [
        OrchestrationResponse,
        OrchestrationResponse
      ];
      const firstUsage = first.getTokenUsage();
      const secondUsage = second.getTokenUsage();
      res
        .header('Content-Type', 'text/plain')
        .send(
          '--- First call (cache write) ---\n' +
            `Response: ${first.getContent()}\n` +
            `Cache tokens created: ${firstUsage.prompt_tokens_details?.cache_creation_tokens ?? 0}\n` +
            `Cache tokens read: ${firstUsage.prompt_tokens_details?.cached_tokens ?? 0}\n\n` +
            '--- Second call (cache read) ---\n' +
            `Response: ${second.getContent()}\n` +
            `Cache tokens created: ${secondUsage.prompt_tokens_details?.cache_creation_tokens ?? 0}\n` +
            `Cache tokens read: ${secondUsage.prompt_tokens_details?.cached_tokens ?? 0}`
        );
    } else if (sampleCase === 'reasoningContent') {
      const reasoningResult = result as OrchestrationResponse;
      const reasoning = reasoningResult.getReasoningContent();
      res
        .header('Content-Type', 'text/plain')
        .send(
          '--- Reasoning ---\n' +
            `${reasoning ? reasoning.join('\n') : '(none)'}\n\n` +
            '--- Answer ---\n' +
            `${reasoningResult.getContent()}`
        );
    } else {
      res
        .header('Content-Type', 'text/plain')
        .send((result as OrchestrationResponse).getContent());
    }
  } catch (error: any) {
    sendError(res, error);
  }
});

app.post(
  '/orchestration-stream/chat-completion-stream',
  express.json(),
  async (req, res) => {
    const controller = new AbortController();
    try {
      const response = await orchestrationChatCompletionStream(
        controller,
        req.body
      );

      // Set headers for event stream.
      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders();

      let connectionAlive = true;

      // Abort the stream if the client connection is closed.
      res.on('close', () => {
        controller.abort();
        connectionAlive = false;
        res.end();
      });

      // Stream the delta content.
      for await (const chunk of response.stream) {
        if (!connectionAlive) {
          break;
        }
        res.write(chunk.getDeltaContent() + '\n');
      }

      // Write the finish reason and token usage after the stream ends.
      if (connectionAlive) {
        const finishReason = response.getFinishReason();
        const tokenUsage = response.getTokenUsage();
        res.write('\n\n---------------------------\n');
        res.write(`Finish reason: ${finishReason}\n`);
        res.write('Token usage:\n');
        res.write(`  - Completion tokens: ${tokenUsage?.completion_tokens}\n`);
        res.write(`  - Prompt tokens: ${tokenUsage?.prompt_tokens}\n`);
        res.write(`  - Total tokens: ${tokenUsage?.total_tokens}\n`);
      }
    } catch (error: any) {
      sendError(res, error, false);
    } finally {
      res.end();
    }
  }
);

app.get(
  '/orchestration-stream/chat-completion-stream-json',
  async (req, res) => {
    const controller = new AbortController();
    try {
      const response =
        await orchestrationChatCompletionStreamWithJsonModuleConfig(controller);

      // Set headers for event stream.
      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders();

      let connectionAlive = true;

      // Abort the stream if the client connection is closed.
      res.on('close', () => {
        controller.abort();
        connectionAlive = false;
        res.end();
      });

      // Stream the delta content.
      for await (const chunk of response.stream) {
        if (!connectionAlive) {
          break;
        }
        res.write(chunk.getDeltaContent() + '\n');
      }

      // Write the finish reason and token usage after the stream ends.
      if (connectionAlive) {
        const finishReason = response.getFinishReason();
        const tokenUsage = response.getTokenUsage();
        res.write('\n\n---------------------------\n');
        res.write(`Finish reason: ${finishReason}\n`);
        res.write('Token usage:\n');
        res.write(`  - Completion tokens: ${tokenUsage?.completion_tokens}\n`);
        res.write(`  - Prompt tokens: ${tokenUsage?.prompt_tokens}\n`);
        res.write(`  - Total tokens: ${tokenUsage?.total_tokens}\n`);
      }
    } catch (error: any) {
      sendError(res, error, false);
    } finally {
      res.end();
    }
  }
);

app.post(
  '/orchestration-stream/chat-completion-stream-tools',
  express.json(),
  async (req, res) => {
    const controller = new AbortController();
    try {
      const response = await chatCompletionStreamWithTools(
        controller,
        req.body
      );

      // Set headers for event stream.
      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders();

      let connectionAlive = true;

      // Abort the stream if the client connection is closed.
      res.on('close', () => {
        controller.abort();
        connectionAlive = false;
        res.end();
      });

      // Stream the delta content.
      for await (const chunk of response.stream) {
        if (!connectionAlive) {
          break;
        }
        res.write(chunk.getDeltaContent() + '\n');
      }

      // Write the finish reason and token usage after the stream ends.
      if (connectionAlive) {
        const finishReason = response.getFinishReason();
        const tokenUsage = response.getTokenUsage();
        res.write('\n\n---------------------------\n');
        res.write(`Finish reason: ${finishReason}\n`);
        res.write('Token usage:\n');
        res.write(`  - Completion tokens: ${tokenUsage?.completion_tokens}\n`);
        res.write(`  - Prompt tokens: ${tokenUsage?.prompt_tokens}\n`);
        res.write(`  - Total tokens: ${tokenUsage?.total_tokens}\n`);
      }
    } catch (error: any) {
      sendError(res, error, false);
    } finally {
      res.end();
    }
  }
);

app.get('/orchestration-stream/reasoning-content', async (req, res) => {
  const controller = new AbortController();
  try {
    const response = await orchestrationReasoningContentStream(controller);

    // Set headers for event stream.
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    let connectionAlive = true;

    // Abort the stream if the client connection is closed.
    res.on('close', () => {
      controller.abort();
      connectionAlive = false;
      res.end();
    });

    // Stream the delta reasoning content and the delta answer content.
    for await (const chunk of response.stream) {
      if (!connectionAlive) {
        break;
      }
      const deltaReasoning = chunk.getDeltaReasoningContent();
      if (deltaReasoning) {
        deltaReasoning.forEach(block => res.write(`[reasoning] ${block}\n`));
      }
      const deltaContent = chunk.getDeltaContent();
      if (deltaContent) {
        res.write(deltaContent);
      }
    }
  } catch (error: any) {
    sendError(res, error, false);
  } finally {
    res.end();
  }
});

/* LangChain */
app.get('/langchain/invoke', async (req, res) => {
  try {
    res.header('Content-Type', 'text/plain').send(await invoke());
  } catch (error: any) {
    sendError(res, error);
  }
});

app.get('/langchain/invoke-reasoning-with-max-tokens', async (req, res) => {
  try {
    res
      .header('Content-Type', 'text/plain')
      .send(await invokeReasoningWithMaxTokens());
  } catch (error: any) {
    sendError(res, error);
  }
});

app.get('/langchain/invoke-with-structured-output', async (req, res) => {
  try {
    const response = await invokeWithStructuredOutputJsonSchema();
    res.send(response);
  } catch (error: any) {
    sendError(res, error);
  }
});

app.get(
  '/langchain/invoke-with-structured-output-orchestration',
  async (req, res) => {
    try {
      const validMethods = [
        'functionCalling',
        'jsonMode',
        'jsonSchema'
      ] as const;
      const method = (req.query.method as string | undefined) ?? 'jsonSchema';
      if (!validMethods.includes(method as (typeof validMethods)[number])) {
        res.status(400).json({
          error: `Invalid method '${method}'. Valid methods are: ${validMethods.join(
            ', '
          )}.`
        });
        return;
      }

      const includeRaw =
        req.query.includeRaw === 'true' || req.query.includeRaw === '1';
      const response = await orchestrationInvokeWithStructuredOutput(
        method as (typeof validMethods)[number],
        includeRaw
      );
      res.send(response);
    } catch (error: any) {
      sendError(res, error);
    }
  }
);

/* LangChain OpenAI (@langchain/openai with @sap-ai-sdk/openai) */
app.get('/langchain-openai/invoke', async (req, res) => {
  try {
    res.header('Content-Type', 'text/plain').send(await invokeChatOpenAi());
  } catch (error) {
    sendError(res, error);
  }
});

app.get('/langchain-openai/invoke-responses', async (req, res) => {
  try {
    res
      .header('Content-Type', 'text/plain')
      .send(await invokeChatOpenAiResponses());
  } catch (error) {
    sendError(res, error);
  }
});

app.get('/langchain-openai/stream', async (req, res) => {
  const controller = new AbortController();
  try {
    const stream = await streamChatOpenAi(controller);
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    let connectionAlive = true;
    res.on('close', () => {
      controller.abort();
      connectionAlive = false;
      res.end();
    });

    let finalResult: AIMessageChunk | undefined;
    for await (const chunk of stream) {
      if (!connectionAlive) {
        break;
      }
      res.write(chunk.text);
      finalResult = finalResult ? finalResult.concat(chunk) : chunk;
    }
    if (connectionAlive && finalResult?.usage_metadata) {
      res.write('\n\n---------------------------\n');
      res.write('Token usage:\n');
      res.write(
        `  - Completion tokens: ${finalResult.usage_metadata.output_tokens}\n`
      );
      res.write(
        `  - Prompt tokens: ${finalResult.usage_metadata.input_tokens}\n`
      );
      res.write(
        `  - Total tokens: ${finalResult.usage_metadata.total_tokens}\n`
      );
    }
  } catch (error) {
    sendError(res, error, false);
  } finally {
    res.end();
  }
});

app.get('/langchain-openai/invoke-agent', async (req, res) => {
  try {
    res
      .header('Content-Type', 'text/plain')
      .send(await invokeChatOpenAiAgent());
  } catch (error) {
    sendError(res, error);
  }
});

app.get('/langchain-openai/invoke-structured-output', async (req, res) => {
  try {
    res.send(await invokeChatOpenAiStructuredOutput());
  } catch (error) {
    sendError(res, error);
  }
});

app.get('/langchain-openai/invoke-reasoning', async (req, res) => {
  try {
    res
      .header('Content-Type', 'text/plain')
      .send(await invokeChatOpenAiReasoning());
  } catch (error) {
    sendError(res, error);
  }
});

app.get('/langchain-openai/embedding', async (req, res) => {
  try {
    const embedding = await embedQueryOpenAi();
    res
      .header('Content-Type', 'text/plain')
      .send(`Got embedding vector with ${embedding.length} dimensions.`);
  } catch (error) {
    sendError(res, error);
  }
});

app.get('/langchain/invoke-chain', async (req, res) => {
  try {
    res.header('Content-Type', 'text/plain').send(await invokeChain());
  } catch (error: any) {
    sendError(res, error);
  }
});

app.get('/langchain/invoke-chain-orchestration', async (req, res) => {
  try {
    res.send(await invokeChainOrchestration());
  } catch (error: any) {
    sendError(res, error);
  }
});

app.get(
  '/langchain/invoke-chain-orchestration-input-filter',
  async (req, res) => {
    try {
      res.send(await invokeChainWithInputFilterOrchestration());
    } catch (error: any) {
      sendError(res, error);
    }
  }
);

app.get(
  '/langchain/invoke-chain-orchestration-output-filter',
  async (req, res) => {
    try {
      res.send(await invokeChainWithOutputFilterOrchestration());
    } catch (error: any) {
      sendError(res, error);
    }
  }
);

app.get('/langchain/invoke-chain-orchestration-masking', async (req, res) => {
  try {
    res.send(await invokeChainWithMasking());
  } catch (error: any) {
    sendError(res, error);
  }
});

app.get('/langchain/invoke-rag-chain', async (req, res) => {
  try {
    res.header('Content-Type', 'text/plain').send(await invokeRagChain());
  } catch (error: any) {
    sendError(res, error);
  }
});

app.get('/langchain/invoke-tool-chain', async (req, res) => {
  try {
    res.header('Content-Type', 'text/plain').send(await invokeToolChain());
  } catch (error: any) {
    sendError(res, error);
  }
});

app.get('/langchain/invoke-mcp-tool-chain', async (req, res) => {
  try {
    res
      .header('Content-Type', 'text/plain')
      .send(await invokeMcpToolChainOrchestration());
  } catch (error: any) {
    sendError(res, error);
  }
});

app.get('/langchain/invoke-tool-chain-orchestration', async (req, res) => {
  try {
    res
      .header('Content-Type', 'text/plain')
      .send(await invokeToolChainOrchestration());
  } catch (error: any) {
    sendError(res, error);
  }
});

app.get('/langchain/invoke-stateful-chain', async (req, res) => {
  try {
    res
      .header('Content-Type', 'text/plain')
      .send(await invokeLangGraphChainOrchestration());
  } catch (error: any) {
    sendError(res, error);
  }
});

app.get('/langchain/invoke-dynamic-model-agent', async (req, res) => {
  try {
    res
      .header('Content-Type', 'text/plain')
      .send(await invokeDynamicModelAgent());
  } catch (error: any) {
    sendError(res, error);
  }
});

app.get('/langchain/invoke-prompt-caching-agent', async (req, res) => {
  try {
    const [first, second] = await invokePromptCachingAgent();

    let response = '--- First call (cache write) ---\n';
    response += `Response: ${first.content}\ncacheCreationTokens: ${first.cacheCreationTokens ?? 0}\n`;
    response += `Cache tokens read: ${first.cachedTokens ?? 0}\n\n`;

    response += '--- Second call (cache read) ---\n';
    response += `Response: ${second.content}\n`;
    response += `Cache tokens created: ${second.cacheCreationTokens ?? 0}\n`;
    response += `Cache tokens read: ${second.cachedTokens ?? 0}\n`;

    res.header('Content-Type', 'text/plain').send(response);
  } catch (error: any) {
    sendError(res, error);
  }
});

app.get('/langchain/stream-azure-openai', async (req, res) => {
  const controller = new AbortController();
  try {
    const stream = await streamChain(controller);
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    let connectionAlive = true;
    res.on('close', () => {
      controller.abort();
      connectionAlive = false;
      res.end();
    });

    let finalResult: AIMessageChunk | undefined;
    for await (const chunk of stream) {
      if (!connectionAlive) {
        break;
      }
      res.write(chunk.content);
      finalResult = finalResult ? finalResult.concat(chunk) : chunk;
    }
    console.log(JSON.stringify(finalResult, null, 2));
    if (connectionAlive && finalResult?.usage_metadata) {
      res.write('\n\n---------------------------\n');
      res.write(
        `Finish reason:  ${typeof finalResult.response_metadata?.finish_reason === 'string' ? finalResult.response_metadata.finish_reason : ''}\n`
      );
      res.write('Token usage:\n');
      res.write(
        `  - Completion tokens: ${finalResult.usage_metadata?.output_tokens}\n`
      );
      res.write(
        `  - Prompt tokens: ${finalResult.usage_metadata?.input_tokens}\n`
      );
      res.write(
        `  - Total tokens: ${finalResult.usage_metadata?.total_tokens}\n`
      );
    }
  } catch (error: any) {
    sendError(res, error, false);
  } finally {
    res.end();
  }
});

app.get('/langchain/stream-orchestration', async (req, res) => {
  const controller = new AbortController();
  try {
    const stream = await streamChainOrchestration(controller);
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    let connectionAlive = true;
    res.on('close', () => {
      controller.abort();
      connectionAlive = false;
      res.end();
    });

    let finalResult: AIMessageChunk | undefined;
    for await (const chunk of stream) {
      if (!connectionAlive) {
        break;
      }
      res.write(chunk.content);
      finalResult = finalResult ? finalResult.concat(chunk) : chunk;
    }
    console.log(JSON.stringify(finalResult, null, 2));
    if (connectionAlive && finalResult?.usage_metadata) {
      res.write('\n\n---------------------------\n');
      res.write(
        `Finish reason:  ${typeof finalResult.response_metadata?.finish_reason === 'string' ? finalResult.response_metadata.finish_reason : ''}\n`
      );
      res.write('Token usage:\n');
      res.write(
        `  - Completion tokens: ${finalResult.usage_metadata?.output_tokens}\n`
      );
      res.write(
        `  - Prompt tokens: ${finalResult.usage_metadata?.input_tokens}\n`
      );
      res.write(
        `  - Total tokens: ${finalResult.usage_metadata?.total_tokens}\n`
      );
    }
  } catch (error: any) {
    sendError(res, error, false);
  } finally {
    res.end();
  }
});

app.get(
  '/langchain/invoke-reasoning-multi-turn-orchestration',
  async (req, res) => {
    try {
      const result = await invokeReasoningMultiTurnOrchestration();
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.send(result);
    } catch (error: any) {
      sendError(res, error);
    }
  }
);

app.get(
  '/langchain/invoke-reasoning-stream-multi-turn-orchestration',
  async (req, res) => {
    try {
      const model = req.query.model as ChatModel | undefined;
      const result = await invokeReasoningStreamMultiTurnOrchestration(model);
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.send(result);
    } catch (error: any) {
      sendError(res, error);
    }
  }
);

app.get('/langchain/stream-reasoning-orchestration', async (req, res) => {
  const controller = new AbortController();
  try {
    const stream = await streamReasoningOrchestration(controller);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    let connectionAlive = true;
    let inReasoning = false;
    res.on('close', () => {
      controller.abort();
      connectionAlive = false;
      res.end();
    });

    let finalResult: AIMessageChunk | undefined;
    for await (const chunk of stream) {
      if (!connectionAlive) {
        break;
      }
      const deltaReasoning = chunk.additional_kwargs.reasoning_content as
        | ReasoningBlock[]
        | undefined;
      if (deltaReasoning?.length) {
        if (!inReasoning) {
          res.write('[reasoning]\n');
          inReasoning = true;
        }
        deltaReasoning.forEach(block => res.write(block.content ?? ''));
      }
      const deltaText = typeof chunk.content === 'string' ? chunk.content : '';
      if (deltaText) {
        if (inReasoning) {
          res.write('\n\n[answer]\n');
          inReasoning = false;
        }
        res.write(deltaText);
      }
      finalResult = finalResult ? finalResult.concat(chunk) : chunk;
    }
    if (connectionAlive) {
      const mergedReasoning = finalResult?.additional_kwargs
        .reasoning_content as ReasoningBlock[] | undefined;
      res.write('\n\n--- Merged via concat() ---\n');
      res.write(
        `Signature preserved: ${!!mergedReasoning?.some(b => b.signature)}\n`
      );
      res.write(
        `Content blocks (raw): ${JSON.stringify(finalResult?.content)}\n`
      );
      res.write(
        `Reasoning tokens: ${finalResult?.usage_metadata?.output_token_details?.reasoning ?? 0}\n`
      );
      res.write(
        `Output tokens:    ${finalResult?.usage_metadata?.output_tokens ?? 0}\n`
      );
    }
  } catch (error: any) {
    sendError(res, error, false);
  } finally {
    res.end();
  }
});

/* Document Grounding */
app.get(
  '/document-grounding/orchestration-grounding-vector',
  async (req, res) => {
    try {
      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders();

      // Create an empty collection.
      const collectionId = await createCollection();
      res.write(`Collection created:\t\t\t${collectionId}\n`);

      // Create a document with the current timestamp.
      const timestamp = Date.now();
      await createDocumentsWithTimestamp(collectionId, timestamp);
      res.write(`Document created with timestamp:\t${timestamp}\n`);

      // Send an orchestration chat completion request with grounding module configured.
      const groundingResult = await orchestrationGrounding(
        'When was the last time SAP AI SDK JavaScript end to end test was executed? Return only the latest timestamp in milliseconds without any other text.'
      );
      res.write(
        `Orchestration responded with timestamp:\t${groundingResult.getContent()}\n`
      );

      // Print the grounding data.
      const groundingResultString =
        groundingResult.getIntermediateResults().grounding?.data
          ?.grounding_result;
      res.write(
        `Orchestration grounding metadata:\t${JSON.stringify(JSON.parse(groundingResultString)[0].metadata)}\n`
      );

      // Delete the created collection.
      await deleteCollection(collectionId);
      res.write(`Collection deleted:\t\t\t${collectionId}\n`);

      res.end();
    } catch (error: any) {
      sendError(res, error);
    }
  }
);

app.get('/document-grounding/retrieve-documents', async (req, res) => {
  try {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    // Create an empty collection.
    const collectionId = await createCollection();
    res.write(`Collection created:\t\t\t${collectionId}\n`);

    // Create a document with the current timestamp.
    const timestamp = Date.now();
    await createDocumentsWithTimestamp(collectionId, timestamp);
    res.write(`Document created with timestamp:\t${timestamp}\n`);

    // Retrieve documents directly from document grounding service.
    const retrievalResult = await retrieveDocuments(
      'When was the last time SAP AI SDK JavaScript end to end test was executed?'
    );

    console.log(JSON.stringify(retrievalResult));

    res.write('Retrieved documents:\n');
    (retrievalResult.results as RetrievalPerFilterSearchResult[]).forEach(
      perFilterSearchResult => {
        res.write(`  - Filter: ${perFilterSearchResult.filterId}\n`);
        perFilterSearchResult.results!.forEach(
          retrievalDataRepositorySearchResult => {
            res.write(
              `    - Data repository: ${retrievalDataRepositorySearchResult.dataRepository.title}\n`
            );
            retrievalDataRepositorySearchResult.dataRepository.documents.forEach(
              retrievalDocument => {
                retrievalDocument.chunks.forEach(chunk => {
                  res.write(`      - Chunk: ${chunk.content}\n`);
                });
              }
            );
          }
        );
      }
    );

    // Delete the created collection.
    await deleteCollection(collectionId);
    res.write(`Collection deleted:\t\t\t${collectionId}\n`);

    res.end();
  } catch (error: any) {
    sendError(res, error);
  }
});

app.get(
  '/document-grounding/orchestration-grounding-help-sap-com',
  async (req, res) => {
    try {
      const groundingResult = await orchestrationGrounding(
        'Give me a short introduction of SAP AI Core.',
        'help.sap.com'
      );
      res
        .header('Content-Type', 'text/plain')
        .send(groundingResult.getContent());
    } catch (error: any) {
      sendError(res, error);
    }
  }
);

app.get('/prompt-registry/template', async (req, res) => {
  try {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    const { id } = await createPromptTemplate(
      'ai-sdk-js-sample',
      'orchestration'
    );
    res.write(`Prompt template created: ${id}\n`);

    const response = await deletePromptTemplate(id);
    res.write(`Prompt template deleted: ${response.message}\n`);

    res.end();
  } catch (error: any) {
    sendError(res, error);
  }
});

app.get('/llm-batch/batches', async (req, res) => {
  try {
    res.send(await listBatches());
  } catch (error: any) {
    sendError(res, error);
  }
});

app.post('/llm-batch/batches', express.json(), async (req, res) => {
  try {
    const { inputUri, outputUri } = req.body;
    res.send(await createBatch(inputUri, outputUri));
  } catch (error: any) {
    sendError(res, error);
  }
});

app.get('/llm-batch/batches/:batchId', async (req, res) => {
  try {
    res.send(await getBatchById(req.params.batchId));
  } catch (error: any) {
    sendError(res, error);
  }
});

app.get('/llm-batch/batches/:batchId/status', async (req, res) => {
  try {
    res.send(await getBatchStatus(req.params.batchId));
  } catch (error: any) {
    sendError(res, error);
  }
});

app.patch('/llm-batch/batches/:batchId/cancel', async (req, res) => {
  try {
    res.send(await cancelBatch(req.params.batchId));
  } catch (error: any) {
    sendError(res, error);
  }
});

app.delete('/llm-batch/batches/:batchId', async (req, res) => {
  try {
    res.send(await deleteBatch(req.params.batchId));
  } catch (error: any) {
    sendError(res, error);
  }
});

app.get('/rpt/predict', async (req, res) => {
  try {
    const data = await predictWithSchema();
    res.write(`Prediction: ${JSON.stringify(data.predictions, null, 2)}\n`);

    res.end();
  } catch (error: any) {
    sendError(res, error);
  }
});

app.get('/rpt/predict-automatic', async (req, res) => {
  try {
    const data = await predictAutomaticParsing();
    res.write(`Prediction: ${JSON.stringify(data.predictions, null, 2)}\n`);

    res.end();
  } catch (error: any) {
    sendError(res, error);
  }
});

app.get('/rpt/predict-parquet', async (_req, res) => {
  try {
    const data = await predictParquetBlob();
    res.write(`Prediction: ${JSON.stringify(data.predictions, null, 2)}\n`);

    res.end();
  } catch (error: any) {
    sendError(res, error);
  }
});

app.get('/rpt/predict-compressed', async (req, res) => {
  try {
    const data = await predictWithSchemaCompressed();
    res.write(`Prediction: ${JSON.stringify(data.predictions, null, 2)}\n`);

    res.end();
  } catch (error: any) {
    sendError(res, error);
  }
});

app.get('/rpt/predict-parquet-file', async (_req, res) => {
  try {
    const data = await predictParquetFile();
    res.write(`Prediction: ${JSON.stringify(data.predictions, null, 2)}\n`);

    res.end();
  } catch (error: any) {
    sendError(res, error);
  }
});

app.get('/rpt/predict-resilient', async (req, res) => {
  try {
    const data = await predictWithSchemaResilient();
    res.write(`Prediction: ${JSON.stringify(data.predictions, null, 2)}\n`);

    res.end();
  } catch (error: any) {
    sendError(res, error);
  }
});

app.get('/rpt/predict-columnar', async (req, res) => {
  try {
    const data = await predictColumnarFormat();
    res.write(`Prediction: ${JSON.stringify(data.predictions, null, 2)}\n`);

    res.end();
  } catch (error: any) {
    sendError(res, error);
  }
});

app.get('/rpt/predict-explanations', async (req, res) => {
  try {
    const data = await predictWithExplanations();
    res.write(`Prediction: ${JSON.stringify(data.predictions, null, 2)}\n`);
    res.write(`Explanations: ${JSON.stringify(data.explanations, null, 2)}\n`);

    res.end();
  } catch (error: any) {
    sendError(res, error);
  }
});

app.get('/rpt/predict-regression', async (req, res) => {
  try {
    const data = await predictRegressionWithConfidenceIntervals();
    res.write(`Prediction: ${JSON.stringify(data.predictions, null, 2)}\n`);

    res.end();
  } catch (error: any) {
    sendError(res, error);
  }
});

app.get('/rpt/predict-top-k', async (req, res) => {
  try {
    const data = await predictWithTopK();
    res.write(`Prediction: ${JSON.stringify(data.predictions, null, 2)}\n`);

    res.end();
  } catch (error: any) {
    sendError(res, error);
  }
});

/* Tabular Orchestration */
app.get('/tabular-orchestration/predict-scenario-context', async (req, res) => {
  try {
    const data = await predictWithScenarioContext();
    res.send(data);
  } catch (error: any) {
    sendError(res, error);
  }
});

app.get('/tabular-orchestration/predict-inline-context', async (req, res) => {
  try {
    const data = await predictWithInlineContext();
    res.send(data);
  } catch (error: any) {
    sendError(res, error);
  }
});

app.get('/tabpfn/predict', async (req, res) => {
  try {
    const data = await predictClassification();
    res.send(JSON.stringify(data, null, 2));
  } catch (error: any) {
    sendError(res, error);
  }
});

app.get('/tabpfn/predict-string-features', async (req, res) => {
  try {
    const data = await predictWithStringFeatures();
    const classLabels: string[] =
      'classes' in data.metadata
        ? (data.metadata.classes ?? []).map(String)
        : [];
    const predictions = data.prediction as number[][];

    const trainLines = [
      'Training data:',
      'product                price    label',
      '─'.repeat(50),
      ...stringFeaturesData.xTrain.map(
        (row, i) =>
          `${row.product.padEnd(22)} $${row.price.toFixed(2).padStart(7)}   ${stringFeaturesData.yTrain[i]}`
      )
    ];

    const probHeader = classLabels.map(l => l.padStart(10)).join('  ');
    const testLines = [
      '',
      'Predictions:',
      `${'product'.padEnd(22)} ${'price'.padStart(8)}   ${'predicted'.padEnd(10)}   ${probHeader}`,
      '─'.repeat(70),
      ...predictions.map((probs, i) => {
        const row = stringFeaturesData.xTest[i];
        const bestIdx = probs.indexOf(Math.max(...probs));
        const bestLabel = classLabels[bestIdx] ?? `class_${bestIdx}`;
        const probStr = probs
          .map(p => `${(p * 100).toFixed(1)}%`.padStart(10))
          .join('  ');
        return `${row.product.padEnd(22)} $${row.price.toFixed(2).padStart(7)}   ${bestLabel.padEnd(10)}   ${probStr}`;
      })
    ];

    res
      .header('Content-Type', 'text/plain')
      .send([...trainLines, ...testLines].join('\n'));
  } catch (error: any) {
    sendError(res, error);
  }
});
