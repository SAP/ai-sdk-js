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

import { serve } from '@hono/node-server';
import { swaggerUI } from '@hono/swagger-ui';
import { OpenAPIHono, createRoute, z } from '@hono/zod-openapi';
import { HTTPException } from 'hono/http-exception';
import { stream } from 'hono/streaming';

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
  OrchestrationStreamChunkResponse,
  OrchestrationStreamResponse,
  ReasoningBlock,
  StreamOptions
} from '@sap-ai-sdk/orchestration';

import type { AIMessageChunk } from '@langchain/core/messages';
import type { Context } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import type { Server } from 'node:http';

const app = new OpenAPIHono();
const port = Number(process.env.PORT ?? 8080);

/* ── helpers ────────────────────────────────────────────────────────────── */

interface StreamWriter {
  write: (input: string) => Promise<unknown>;
}

function errorStatus(error: any): ContentfulStatusCode {
  return (error.cause?.status ?? 500) as ContentfulStatusCode;
}

function errorBody(error: any): string {
  const data = error.cause?.response?.data;
  if (typeof data === 'string') {
    return data;
  }
  if (data !== undefined) {
    return JSON.stringify(data);
  }
  return String(error.message ?? error);
}

app.onError((error, c) => {
  if (error instanceof HTTPException) {
    return error.getResponse();
  }
  console.error(error.stack);
  return c.text(errorBody(error), errorStatus(error));
});

function registerGet(
  path: string,
  tag: string,
  summary: string,
  description: string,
  handler: (c: Context) => Response | Promise<Response>
): void {
  app.openapi(
    createRoute({
      method: 'get',
      path,
      tags: [tag],
      summary,
      responses: { 200: { description } }
    }),
    handler
  );
}

function streamOperations(
  c: Context,
  fn: (s: StreamWriter) => Promise<void>
): Response {
  return stream(c, async s => {
    try {
      await fn(s);
    } catch (error: any) {
      console.error(error.stack);
      await s.write(`Error: ${errorBody(error)}\n`);
    }
  });
}

function writeUsageFooter(
  s: StreamWriter,
  finishReason: string | null | undefined,
  usage: { completion?: number; prompt?: number; total?: number }
): Promise<unknown> {
  return s.write(
    '\n\n---------------------------\n' +
      `Finish reason: ${finishReason ?? ''}\n` +
      'Token usage:\n' +
      `  - Completion tokens: ${usage.completion}\n` +
      `  - Prompt tokens: ${usage.prompt}\n` +
      `  - Total tokens: ${usage.total}\n`
  );
}

function streamWithAbort(
  c: Context,
  fn: (s: StreamWriter, controller: AbortController) => Promise<void>
): Response {
  const controller = new AbortController();
  return stream(c, async s => {
    s.onAbort(() => controller.abort());
    try {
      await fn(s, controller);
    } catch (error: any) {
      console.error(error.stack);
    }
  });
}

function streamOrchestration(
  c: Context,
  getResponse: (
    controller: AbortController
  ) => Promise<OrchestrationStreamResponse<OrchestrationStreamChunkResponse>>
): Response {
  return streamWithAbort(c, async (s, controller) => {
    const response = await getResponse(controller);
    for await (const chunk of response.stream) {
      await s.write(chunk.getDeltaContent() + '\n');
    }
    const tokenUsage = response.getTokenUsage();
    await writeUsageFooter(s, response.getFinishReason(), {
      completion: tokenUsage?.completion_tokens,
      prompt: tokenUsage?.prompt_tokens,
      total: tokenUsage?.total_tokens
    });
  });
}

function streamLangChain(
  c: Context,
  getChunks: (
    controller: AbortController
  ) => Promise<AsyncIterable<AIMessageChunk>>
): Response {
  return streamWithAbort(c, async (s, controller) => {
    const chunks = await getChunks(controller);
    let finalResult: AIMessageChunk | undefined;
    for await (const chunk of chunks) {
      await s.write(chunk.content as string);
      finalResult = finalResult ? finalResult.concat(chunk) : chunk;
    }
    console.log(JSON.stringify(finalResult, null, 2));
    if (finalResult?.usage_metadata) {
      const finishReason =
        typeof finalResult.response_metadata?.finish_reason === 'string'
          ? finalResult.response_metadata.finish_reason
          : '';
      await writeUsageFooter(s, ` ${finishReason}`, {
        completion: finalResult.usage_metadata.output_tokens,
        prompt: finalResult.usage_metadata.input_tokens,
        total: finalResult.usage_metadata.total_tokens
      });
    }
  });
}

/* ── health ─────────────────────────────────────────────────────────────── */

registerGet('/', 'Health', 'Health check', 'OK', c =>
  c.html(
    '<html><body><p>Hello World! 🌍</p><p><a href="/docs">API Docs (Swagger UI)</a> | <a href="/openai-realtime">Realtime Demo</a></p></body></html>'
  )
);

registerGet('/health', 'Health', 'Health check', 'OK', c =>
  c.text('Hello World! 🌍')
);

/* ── OpenAI Realtime ────────────────────────────────────────────────────── */

app.openapi(
  createRoute({
    method: 'post',
    path: '/openai-realtime/transcribe',
    tags: ['OpenAI Realtime'],
    summary: 'Transcribe WAV audio using Orchestration',
    request: {
      query: z.object({ id: z.string().optional() }),
      body: {
        content: {
          'audio/wav': {
            schema: z.string().openapi({ format: 'binary' })
          }
        }
      }
    },
    responses: { 200: { description: 'Transcript result' } }
  }),
  async c => {
    const id = c.req.query('id');
    const wavBuffer = Buffer.from(await c.req.arrayBuffer());
    if (wavBuffer.byteLength > 10 * 1024 * 1024) {
      return c.text('Payload too large', 413);
    }
    const fileData = `data:audio/wav;base64,${wavBuffer.toString('base64')}`;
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
    return c.json({ id, text: result.getContent() ?? '' });
  }
);

registerGet(
  '/openai-realtime',
  'OpenAI Realtime',
  'OpenAI Realtime demo SPA',
  'Realtime demo HTML page',
  async c => {
    const html = await readFile(
      join(import.meta.dirname, 'openai-realtime-spa.html'),
      'utf8'
    );
    return c.html(html);
  }
);

app.get('/img/ai-sdk-logo.svg', async c => {
  const svg = await readFile(
    join(import.meta.dirname, '..', 'img', 'ai-sdk-logo.svg'),
    'utf8'
  );
  return c.body(svg, 200, { 'Content-Type': 'image/svg+xml' });
});

/* ── AI API ─────────────────────────────────────────────────────────────── */

function registerDeploymentListRoute(
  path: string,
  summary: string,
  fn: typeof getDeployments
): void {
  app.openapi(
    createRoute({
      method: 'get',
      path,
      tags: ['AI API'],
      summary,
      request: { query: z.object({ status: z.string().optional() }) },
      responses: { 200: { description: 'Deployments list' } }
    }),
    async c =>
      c.json(await fn('default', c.req.query('status') as AiDeploymentStatus))
  );
}

registerDeploymentListRoute(
  '/ai-api/deployments',
  'List deployments',
  getDeployments
);
registerDeploymentListRoute(
  '/ai-api/deployments-with-destination',
  'List deployments with destination',
  getDeploymentsWithDestination
);

function registerConfigIdRoute(
  method: 'post' | 'patch',
  path: string,
  summary: string,
  description: string,
  fn: (configurationId: string, resourceGroup: string) => Promise<unknown>
): void {
  app.openapi(
    createRoute({
      method,
      path,
      tags: ['AI API'],
      summary,
      request: {
        body: {
          content: {
            'application/json': {
              schema: z.object({ configurationId: z.string() })
            }
          }
        }
      },
      responses: { 200: { description } }
    }),
    async c => {
      const { configurationId } = c.req.valid('json');
      return c.json(await fn(configurationId, 'default'));
    }
  );
}

registerConfigIdRoute(
  'post',
  '/ai-api/deployment/create',
  'Create deployment',
  'Created deployment',
  createDeployment
);
registerConfigIdRoute(
  'patch',
  '/ai-api/deployment/batch-stop',
  'Batch stop deployments',
  'Stopped deployments',
  stopDeployments
);

app.openapi(
  createRoute({
    method: 'delete',
    path: '/ai-api/deployment/batch-delete',
    tags: ['AI API'],
    summary: 'Batch delete deployments',
    responses: { 200: { description: 'Deleted deployments' } }
  }),
  async c => c.json(await deleteDeployments('default'))
);

registerGet(
  '/ai-api/scenarios',
  'AI API',
  'List scenarios',
  'Scenarios list',
  async c => c.json(await getScenarios('default'))
);

registerGet(
  '/ai-api/models',
  'AI API',
  'List models in foundation-models scenario',
  'Models list',
  async c => c.json(await getModelsInScenario('foundation-models', 'default'))
);

app.openapi(
  createRoute({
    method: 'get',
    path: '/ai-api/models/discovery',
    tags: ['AI API'],
    summary: 'Discover available foundation models',
    request: {
      query: z.object({
        capability: z.string().optional(),
        latestOnly: z.string().optional(),
        activeOnly: z.string().optional()
      })
    },
    responses: { 200: { description: 'Discovered models' } }
  }),
  async c => {
    let models = await getAllAvailableModels();
    const capability = c.req.query('capability');
    const latestOnly = c.req.query('latestOnly');
    const activeOnly = c.req.query('activeOnly');

    if (capability) {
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
      return c.json(getFoundationModelLatestVersions(models));
    }
    return c.json(models);
  }
);

registerGet(
  '/ai-api/deployment-id',
  'AI API',
  'Resolve deployment ID for gpt-5.4',
  'Deployment ID',
  async c =>
    c.text(await getFoundationModelDeploymentId('gpt-5.4', 'azure-openai'))
);

/* ── Foundation Models (Azure OpenAI) ──────────────────────────────────── */

const azureContentRoutes: [
  string,
  string,
  string,
  () => Promise<{ getContent: () => string | null | undefined }>
][] = [
  [
    '/azure-openai/chat-completion',
    'Chat completion',
    'Chat response',
    chatCompletion
  ],
  [
    '/azure-openai/chat-completion-with-destination',
    'Chat completion with destination',
    'Chat response',
    chatCompletionWithDestination
  ],
  [
    '/azure-openai/invoke-tool-chain',
    'Chat completion with function call',
    'Tool chain response',
    chatCompletionWithFunctionCall
  ]
];

for (const [path, summary, description, fn] of azureContentRoutes) {
  registerGet(path, 'Azure OpenAI', summary, description, async c => {
    const response = await fn();
    return c.text(response.getContent() ?? '');
  });
}

registerGet(
  '/azure-openai/chat-completion-stream',
  'Azure OpenAI',
  'Chat completion (streaming)',
  'SSE stream',
  c =>
    streamWithAbort(c, async (s, controller) => {
      const response = await azureChatCompletionStream(controller.signal);
      for await (const chunk of response.stream.toContentStream()) {
        await s.write(chunk);
      }
      const tokenUsage = response.getTokenUsage()!;
      await writeUsageFooter(s, response.getFinishReason(), {
        completion: tokenUsage.completion_tokens,
        prompt: tokenUsage.prompt_tokens,
        total: tokenUsage.total_tokens
      });
    })
);

registerGet(
  '/azure-openai/embedding',
  'Azure OpenAI',
  'Compute embedding',
  'Embedding result',
  async c => {
    const response = await computeEmbedding();
    if (!response.getEmbedding()?.length) {
      return c.text(
        'No embedding vector returned.',
        500 as ContentfulStatusCode
      );
    }
    return c.text('Number crunching success, got a nice vector.');
  }
);

/* ── Foundation Models (OpenAI SDK) ────────────────────────────────────── */

const openAiTextRoutes: [
  string,
  string,
  string,
  () => Promise<string | null | undefined>
][] = [
  [
    '/openai/chat-completion',
    'Chat completion',
    'Chat response',
    openAiSdkChatCompletion
  ],
  [
    '/openai/chat-completion-parse',
    'Chat completion with parsing',
    'Parsed response',
    openAiSdkChatCompletionParse
  ],
  [
    '/openai/chat-completion-per-request-model',
    'Chat completion with per-request model',
    'Chat response',
    chatCompletionPerRequestModel
  ],
  ['/openai/responses', 'Responses API', 'Response', responsesApi],
  [
    '/openai/responses-parse',
    'Responses API with parsing',
    'Parsed response',
    responsesApiParse
  ],
  [
    '/openai/responses-stateful',
    'Responses API (stateful)',
    'Response',
    responsesApiStateful
  ],
  [
    '/openai/responses-multi-turn',
    'Responses API (multi-turn)',
    'Response',
    responsesApiMultiTurn
  ]
];

for (const [path, summary, description, fn] of openAiTextRoutes) {
  registerGet(path, 'OpenAI SDK', summary, description, async c =>
    c.text((await fn()) ?? '')
  );
}

registerGet(
  '/openai/chat-completion-stream',
  'OpenAI SDK',
  'Chat completion (streaming)',
  'SSE stream',
  c =>
    stream(c, async s => {
      try {
        const chunks = await openAiSdkChatCompletionStream();
        for await (const chunk of chunks) {
          await s.write(chunk.choices[0]?.delta?.content ?? '');
        }
      } catch (error: any) {
        console.error(error.stack);
      }
    })
);

registerGet(
  '/openai/embedding',
  'OpenAI SDK',
  'Compute embedding',
  'Embedding dimensions',
  async c => {
    const embedding = await openAiSdkComputeEmbedding();
    return c.text(`Got embedding vector with ${embedding.length} dimensions.`);
  }
);

registerGet(
  '/openai/responses-stream',
  'OpenAI SDK',
  'Responses API (streaming)',
  'SSE stream',
  c =>
    stream(c, async s => {
      try {
        const events = await responsesApiStream();
        for await (const event of events) {
          if (event.type === 'response.output_text.delta') {
            await s.write(event.delta ?? '');
          }
        }
      } catch (error: any) {
        console.error(error.stack);
      }
    })
);

/* ── Orchestration ──────────────────────────────────────────────────────── */

const orchestrationCases = {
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
} as const;

type OrchestrationSampleCase = keyof typeof orchestrationCases;

const orchestrationSampleCases = Object.keys(orchestrationCases) as [
  OrchestrationSampleCase,
  ...OrchestrationSampleCase[]
];

const orchestrationFormatters: Partial<
  Record<OrchestrationSampleCase, (result: any) => string>
> = {
  inputFiltering: result =>
    `Input filter applied successfully with response:\n${JSON.stringify(result, null, 2)}`,
  outputFiltering: (result: OrchestrationResponse) =>
    `Output filter applied successfully with threshold results:\n${JSON.stringify(result.getIntermediateResults().output_filtering!.data!, null, 2)}`,
  responseFormat: result =>
    `Response format applied successfully with response:\n${JSON.stringify(result, null, 2)}`,
  embeddingWithMasking: (result: OrchestrationEmbeddingResponse) => {
    const embedding = result.getEmbeddings().map(item => item.embedding);
    return `Embedding with masking applied successfully:${JSON.stringify(result.getIntermediateResults()?.input_masking?.data, null, 2)}\nEmbeddings: ${JSON.stringify(embedding)}\nUsage - Prompt tokens: ${result.getTokenUsage()?.prompt_tokens ?? ''}\nUsage - Total tokens: ${result.getTokenUsage()?.total_tokens ?? ''}`;
  },
  fallbackModules: (result: OrchestrationResponse) =>
    `Fallback modules executed successfully.\nIntermediate Failures: ${JSON.stringify(result.getIntermediateFailures(), null, 2)}\nFinal Content: ${result.getContent()}`,
  sonarWithCitations: (result: OrchestrationResponse) => {
    const citations = result.getCitations();
    const citationText = citations?.length
      ? 'Citations:\n' +
        citations
          .map(c => `  [${c.ref_id ?? ''}] ${c.title}: ${c.url}`)
          .join('\n') +
        '\n'
      : 'No citations found in the response.\n';
    return `Response: ${result.getContent()}\n\n${citationText}`;
  },
  cacheControl: ([first, second]: [
    OrchestrationResponse,
    OrchestrationResponse
  ]) => {
    const firstUsage = first.getTokenUsage();
    const secondUsage = second.getTokenUsage();
    return (
      '--- First call (cache write) ---\n' +
      `Response: ${first.getContent()}\n` +
      `Cache tokens created: ${firstUsage.prompt_tokens_details?.cache_creation_tokens ?? 0}\n` +
      `Cache tokens read: ${firstUsage.prompt_tokens_details?.cached_tokens ?? 0}\n\n` +
      '--- Second call (cache read) ---\n' +
      `Response: ${second.getContent()}\n` +
      `Cache tokens created: ${secondUsage.prompt_tokens_details?.cache_creation_tokens ?? 0}\n` +
      `Cache tokens read: ${secondUsage.prompt_tokens_details?.cached_tokens ?? 0}`
    );
  },
  reasoningContent: (result: OrchestrationResponse) => {
    const reasoning = result.getReasoningContent();
    return (
      '--- Reasoning ---\n' +
      `${reasoning ? reasoning.join('\n') : '(none)'}\n\n` +
      '--- Answer ---\n' +
      `${result.getContent()}`
    );
  }
};

app.openapi(
  createRoute({
    method: 'get',
    path: '/orchestration/file',
    tags: ['Orchestration'],
    summary: 'Chat completion with file input',
    request: {
      query: z.object({
        type: z.enum(['pdf', 'csv', 'docx', 'mp3']),
        model: z.string().optional()
      })
    },
    responses: { 200: { description: 'File chat response' } }
  }),
  async c => {
    const fileType = c.req.query('type') as 'pdf' | 'csv' | 'docx' | 'mp3';
    const model = c.req.query('model');
    const result = await orchestrationChatCompletionFile(fileType, { model });
    return c.text(result.getContent() ?? '');
  }
);

app.openapi(
  createRoute({
    method: 'get',
    path: '/orchestration/{sampleCase}',
    tags: ['Orchestration'],
    summary: 'Run orchestration sample case',
    request: {
      params: z.object({ sampleCase: z.enum(orchestrationSampleCases) })
    },
    responses: { 200: { description: 'Sample case result' } }
  }),
  async c => {
    const sampleCase = c.req.param('sampleCase') as OrchestrationSampleCase;
    const testCase =
      orchestrationCases[sampleCase] || orchestrationChatCompletion;
    const result = await testCase();
    const format = orchestrationFormatters[sampleCase];
    return c.text(
      format
        ? format(result)
        : ((result as OrchestrationResponse).getContent() ?? '')
    );
  }
);

function registerOrchestrationStreamPost(
  path: string,
  summary: string,
  fn: (
    controller: AbortController,
    body: StreamOptions
  ) => Promise<OrchestrationStreamResponse<OrchestrationStreamChunkResponse>>
): void {
  app.openapi(
    createRoute({
      method: 'post',
      path,
      tags: ['Orchestration'],
      summary,
      request: {
        body: {
          required: false,
          content: { 'application/json': { schema: z.looseObject({}) } }
        }
      },
      responses: { 200: { description: 'SSE stream' } }
    }),
    c => {
      const body = c.req.valid('json') as StreamOptions;
      return streamOrchestration(c, controller => fn(controller, body));
    }
  );
}

registerOrchestrationStreamPost(
  '/orchestration-stream/chat-completion-stream',
  'Orchestration chat completion (streaming)',
  orchestrationChatCompletionStream
);

registerGet(
  '/orchestration-stream/chat-completion-stream-json',
  'Orchestration',
  'Orchestration chat completion stream with JSON module config',
  'SSE stream',
  c =>
    streamOrchestration(c, controller =>
      orchestrationChatCompletionStreamWithJsonModuleConfig(controller)
    )
);

registerOrchestrationStreamPost(
  '/orchestration-stream/chat-completion-stream-tools',
  'Orchestration chat completion stream with tools',
  chatCompletionStreamWithTools
);

registerGet(
  '/orchestration-stream/reasoning-content',
  'Orchestration',
  'Orchestration reasoning content (streaming)',
  'SSE stream',
  c =>
    streamWithAbort(c, async (s, controller) => {
      const response = await orchestrationReasoningContentStream(controller);
      for await (const chunk of response.stream) {
        for (const block of chunk.getDeltaReasoningContent() ?? []) {
          await s.write(`[reasoning] ${block}\n`);
        }
        const deltaContent = chunk.getDeltaContent();
        if (deltaContent) {
          await s.write(deltaContent);
        }
      }
    })
);

/* ── LangChain ──────────────────────────────────────────────────────────── */

const langChainTextRoutes: [string, string, string, () => Promise<string>][] = [
  [
    '/langchain/invoke',
    'Invoke LangChain chain (Azure OpenAI)',
    'Chain result',
    invoke
  ],
  [
    '/langchain/invoke-reasoning-with-max-tokens',
    'Invoke reasoning with max tokens',
    'Chain result',
    invokeReasoningWithMaxTokens
  ],
  [
    '/langchain/invoke-chain',
    'Invoke chain (Azure OpenAI)',
    'Chain result',
    invokeChain
  ],
  [
    '/langchain/invoke-rag-chain',
    'Invoke RAG chain',
    'RAG result',
    invokeRagChain
  ],
  [
    '/langchain/invoke-tool-chain',
    'Invoke tool chain (Azure OpenAI)',
    'Tool chain result',
    invokeToolChain
  ],
  [
    '/langchain/invoke-mcp-tool-chain',
    'Invoke MCP tool chain (orchestration)',
    'MCP tool chain result',
    invokeMcpToolChainOrchestration
  ],
  [
    '/langchain/invoke-tool-chain-orchestration',
    'Invoke tool chain (orchestration)',
    'Tool chain result',
    invokeToolChainOrchestration
  ],
  [
    '/langchain/invoke-stateful-chain',
    'Invoke stateful LangGraph chain (orchestration)',
    'Stateful chain result',
    invokeLangGraphChainOrchestration
  ],
  [
    '/langchain/invoke-dynamic-model-agent',
    'Invoke dynamic model agent',
    'Agent result',
    invokeDynamicModelAgent
  ],
  [
    '/langchain/invoke-reasoning-multi-turn-orchestration',
    'Invoke multi-turn reasoning (orchestration)',
    'Reasoning result',
    invokeReasoningMultiTurnOrchestration
  ]
];

for (const [path, summary, description, fn] of langChainTextRoutes) {
  registerGet(path, 'LangChain', summary, description, async c =>
    c.text(await fn())
  );
}

const langChainJsonRoutes: [string, string, string, () => Promise<unknown>][] =
  [
    [
      '/langchain/invoke-with-structured-output',
      'Invoke with structured output (JSON schema)',
      'Structured output',
      invokeWithStructuredOutputJsonSchema
    ],
    [
      '/langchain/invoke-chain-orchestration',
      'Invoke chain (orchestration)',
      'Chain result',
      invokeChainOrchestration
    ],
    [
      '/langchain/invoke-chain-orchestration-input-filter',
      'Invoke chain with input filter (orchestration)',
      'Chain result',
      invokeChainWithInputFilterOrchestration
    ],
    [
      '/langchain/invoke-chain-orchestration-output-filter',
      'Invoke chain with output filter (orchestration)',
      'Chain result',
      invokeChainWithOutputFilterOrchestration
    ],
    [
      '/langchain/invoke-chain-orchestration-masking',
      'Invoke chain with masking (orchestration)',
      'Chain result',
      invokeChainWithMasking
    ]
  ];

for (const [path, summary, description, fn] of langChainJsonRoutes) {
  registerGet(path, 'LangChain', summary, description, async c =>
    c.json(await fn())
  );
}

app.openapi(
  createRoute({
    method: 'get',
    path: '/langchain/invoke-with-structured-output-orchestration',
    tags: ['LangChain'],
    summary: 'Invoke with structured output (orchestration)',
    request: {
      query: z.object({
        method: z
          .enum(['functionCalling', 'jsonMode', 'jsonSchema'])
          .optional()
          .default('jsonSchema'),
        includeRaw: z.string().optional()
      })
    },
    responses: {
      200: { description: 'Structured output' },
      400: { description: 'Invalid method' }
    }
  }),
  async c => {
    const validMethods = ['functionCalling', 'jsonMode', 'jsonSchema'] as const;
    const method = c.req.query('method') ?? 'jsonSchema';
    if (!validMethods.includes(method as (typeof validMethods)[number])) {
      return c.json(
        {
          error: `Invalid method '${method}'. Valid methods are: ${validMethods.join(', ')}.`
        },
        400
      );
    }
    const includeRaw =
      c.req.query('includeRaw') === 'true' || c.req.query('includeRaw') === '1';
    return c.json(
      await orchestrationInvokeWithStructuredOutput(
        method as (typeof validMethods)[number],
        includeRaw
      )
    );
  }
);

registerGet(
  '/langchain/invoke-prompt-caching-agent',
  'LangChain',
  'Invoke prompt caching agent',
  'Caching agent result',
  async c => {
    const [first, second] = await invokePromptCachingAgent();
    const response =
      '--- First call (cache write) ---\n' +
      `Response: ${first.content}\ncacheCreationTokens: ${first.cacheCreationTokens ?? 0}\n` +
      `Cache tokens read: ${first.cachedTokens ?? 0}\n\n` +
      '--- Second call (cache read) ---\n' +
      `Response: ${second.content}\n` +
      `Cache tokens created: ${second.cacheCreationTokens ?? 0}\n` +
      `Cache tokens read: ${second.cachedTokens ?? 0}\n`;
    return c.text(response);
  }
);

registerGet(
  '/langchain/stream-azure-openai',
  'LangChain',
  'Stream chain (Azure OpenAI)',
  'SSE stream',
  c => streamLangChain(c, streamChain)
);

registerGet(
  '/langchain/stream-orchestration',
  'LangChain',
  'Stream chain (orchestration)',
  'SSE stream',
  c => streamLangChain(c, streamChainOrchestration)
);

app.openapi(
  createRoute({
    method: 'get',
    path: '/langchain/invoke-reasoning-stream-multi-turn-orchestration',
    tags: ['LangChain'],
    summary: 'Invoke streamed multi-turn reasoning (orchestration)',
    request: {
      query: z.object({ model: z.string().optional() })
    },
    responses: { 200: { description: 'Reasoning result' } }
  }),
  async c => {
    const model = c.req.query('model');
    return c.text(await invokeReasoningStreamMultiTurnOrchestration(model));
  }
);

async function writeReasoningChunk(
  s: StreamWriter,
  chunk: AIMessageChunk,
  inReasoning: boolean
): Promise<boolean> {
  let active = inReasoning;
  const deltaReasoning = chunk.additional_kwargs.reasoning_content as
    | ReasoningBlock[]
    | undefined;
  if (deltaReasoning?.length) {
    if (!active) {
      await s.write('[reasoning]\n');
      active = true;
    }
    for (const block of deltaReasoning) {
      await s.write(block.content ?? '');
    }
  }
  const deltaText = typeof chunk.content === 'string' ? chunk.content : '';
  if (deltaText) {
    if (active) {
      await s.write('\n\n[answer]\n');
      active = false;
    }
    await s.write(deltaText);
  }
  return active;
}

async function writeReasoningSummary(
  s: StreamWriter,
  finalResult: AIMessageChunk | undefined
): Promise<void> {
  const mergedReasoning = finalResult?.additional_kwargs.reasoning_content as
    | ReasoningBlock[]
    | undefined;
  await s.write('\n\n--- Merged via concat() ---\n');
  await s.write(
    `Signature preserved: ${!!mergedReasoning?.some(b => b.signature)}\n`
  );
  await s.write(
    `Content blocks (raw): ${JSON.stringify(finalResult?.content)}\n`
  );
  await s.write(
    `Reasoning tokens: ${finalResult?.usage_metadata?.output_token_details?.reasoning ?? 0}\n`
  );
  await s.write(
    `Output tokens:    ${finalResult?.usage_metadata?.output_tokens ?? 0}\n`
  );
}

registerGet(
  '/langchain/stream-reasoning-orchestration',
  'LangChain',
  'Stream reasoning (orchestration)',
  'SSE stream',
  c =>
    streamWithAbort(c, async (s, controller) => {
      const chunks = await streamReasoningOrchestration(controller);
      let inReasoning = false;
      let finalResult: AIMessageChunk | undefined;
      for await (const chunk of chunks) {
        if (controller.signal.aborted) {
          break;
        }
        inReasoning = await writeReasoningChunk(s, chunk, inReasoning);
        finalResult = finalResult ? finalResult.concat(chunk) : chunk;
      }
      if (!controller.signal.aborted) {
        await writeReasoningSummary(s, finalResult);
      }
    })
);

/* ── Document Grounding ─────────────────────────────────────────────────── */

async function withTimestampedCollection(
  s: StreamWriter,
  action: () => Promise<void>
): Promise<void> {
  const collectionId = await createCollection();
  await s.write(`Collection created:\t\t\t${collectionId}\n`);

  const timestamp = Date.now();
  await createDocumentsWithTimestamp(collectionId, timestamp);
  await s.write(`Document created with timestamp:\t${timestamp}\n`);

  await action();

  await deleteCollection(collectionId);
  await s.write(`Collection deleted:\t\t\t${collectionId}\n`);
}

registerGet(
  '/document-grounding/orchestration-grounding-vector',
  'Document Grounding',
  'Create collection, ground, delete collection (vector)',
  'SSE stream of operations',
  c =>
    streamOperations(c, s =>
      withTimestampedCollection(s, async () => {
        const groundingResult = await orchestrationGrounding(
          'When was the last time SAP AI SDK JavaScript end to end test was executed? Return only the latest timestamp in milliseconds without any other text.'
        );
        await s.write(
          `Orchestration responded with timestamp:\t${groundingResult.getContent()}\n`
        );
        const groundingResultString =
          groundingResult.getIntermediateResults().grounding?.data
            ?.grounding_result;
        await s.write(
          `Orchestration grounding metadata:\t${JSON.stringify(JSON.parse(groundingResultString)[0].metadata)}\n`
        );
      })
    )
);

registerGet(
  '/document-grounding/retrieve-documents',
  'Document Grounding',
  'Create collection, retrieve documents, delete collection',
  'SSE stream of operations',
  c =>
    streamOperations(c, s =>
      withTimestampedCollection(s, async () => {
        const retrievalResult = await retrieveDocuments(
          'When was the last time SAP AI SDK JavaScript end to end test was executed?'
        );
        console.log(JSON.stringify(retrievalResult));

        await s.write('Retrieved documents:\n');
        for (const perFilterSearchResult of retrievalResult.results as RetrievalPerFilterSearchResult[]) {
          await s.write(`  - Filter: ${perFilterSearchResult.filterId}\n`);
          for (const repoResult of perFilterSearchResult.results!) {
            await s.write(
              `    - Data repository: ${repoResult.dataRepository.title}\n`
            );
            for (const doc of repoResult.dataRepository.documents) {
              for (const chunk of doc.chunks) {
                await s.write(`      - Chunk: ${chunk.content}\n`);
              }
            }
          }
        }
      })
    )
);

registerGet(
  '/document-grounding/orchestration-grounding-help-sap-com',
  'Document Grounding',
  'Grounding via help.sap.com',
  'Grounding result',
  async c => {
    const groundingResult = await orchestrationGrounding(
      'Give me a short introduction of SAP AI Core.',
      'help.sap.com'
    );
    return c.text(groundingResult.getContent() ?? '');
  }
);

/* ── Prompt Registry ────────────────────────────────────────────────────── */

registerGet(
  '/prompt-registry/template',
  'Prompt Registry',
  'Create and delete a prompt template',
  'SSE stream of operations',
  c =>
    streamOperations(c, async s => {
      const { id } = await createPromptTemplate(
        'ai-sdk-js-sample',
        'orchestration'
      );
      await s.write(`Prompt template created: ${id}\n`);

      const response = await deletePromptTemplate(id);
      await s.write(`Prompt template deleted: ${response.message}\n`);
    })
);

/* ── LLM Batch ──────────────────────────────────────────────────────────── */

registerGet(
  '/llm-batch/batches',
  'LLM Batch',
  'List batches',
  'Batches list',
  async c => c.json(await listBatches())
);

app.openapi(
  createRoute({
    method: 'post',
    path: '/llm-batch/batches',
    tags: ['LLM Batch'],
    summary: 'Create batch',
    request: {
      body: {
        content: {
          'application/json': {
            schema: z.object({
              inputUri: z.string(),
              outputUri: z.string()
            })
          }
        }
      }
    },
    responses: { 200: { description: 'Created batch' } }
  }),
  async c => {
    const { inputUri, outputUri } = c.req.valid('json');
    return c.json(await createBatch(inputUri, outputUri));
  }
);

const batchIdParams = z.object({ batchId: z.string() });

const batchIdRoutes: [
  'get' | 'patch' | 'delete',
  string,
  string,
  string,
  (batchId: string) => Promise<unknown>
][] = [
  [
    'get',
    '/llm-batch/batches/{batchId}',
    'Get batch by ID',
    'Batch details',
    getBatchById
  ],
  [
    'get',
    '/llm-batch/batches/{batchId}/status',
    'Get batch status',
    'Batch status',
    getBatchStatus
  ],
  [
    'patch',
    '/llm-batch/batches/{batchId}/cancel',
    'Cancel batch',
    'Cancelled batch',
    cancelBatch
  ],
  [
    'delete',
    '/llm-batch/batches/{batchId}',
    'Delete batch',
    'Deleted batch',
    deleteBatch
  ]
];

for (const [method, path, summary, description, fn] of batchIdRoutes) {
  app.openapi(
    createRoute({
      method,
      path,
      tags: ['LLM Batch'],
      summary,
      request: { params: batchIdParams },
      responses: { 200: { description } }
    }),
    async c => c.json(await fn(c.req.valid('param').batchId))
  );
}

/* ── RPT ────────────────────────────────────────────────────────────────── */

const rptRoutes: [string, string, () => Promise<{ predictions: unknown }>][] = [
  ['/rpt/predict', 'Predict with schema', predictWithSchema],
  [
    '/rpt/predict-automatic',
    'Predict with automatic parsing',
    predictAutomaticParsing
  ],
  ['/rpt/predict-parquet', 'Predict with parquet blob', predictParquetBlob],
  [
    '/rpt/predict-compressed',
    'Predict with schema (compressed)',
    predictWithSchemaCompressed
  ],
  [
    '/rpt/predict-parquet-file',
    'Predict with parquet file',
    predictParquetFile
  ],
  [
    '/rpt/predict-resilient',
    'Predict with schema (resilient)',
    predictWithSchemaResilient
  ],
  [
    '/rpt/predict-columnar',
    'Predict with columnar format',
    predictColumnarFormat
  ],
  [
    '/rpt/predict-regression',
    'Predict regression with confidence intervals',
    predictRegressionWithConfidenceIntervals
  ],
  ['/rpt/predict-top-k', 'Predict with top-K probabilities', predictWithTopK]
];

for (const [path, summary, fn] of rptRoutes) {
  registerGet(path, 'RPT', summary, 'Prediction result', async c => {
    const data = await fn();
    return c.text(`Prediction: ${JSON.stringify(data.predictions, null, 2)}\n`);
  });
}

registerGet(
  '/rpt/predict-explanations',
  'RPT',
  'Predict with explanations',
  'Prediction and explanations result',
  async c => {
    const data = await predictWithExplanations();
    return c.text(
      `Prediction: ${JSON.stringify(data.predictions, null, 2)}\n` +
        `Explanations: ${JSON.stringify(data.explanations, null, 2)}\n`
    );
  }
);

/* ── Tabular Orchestration ──────────────────────────────────────────────── */

registerGet(
  '/tabular-orchestration/predict-scenario-context',
  'Tabular Orchestration',
  'Predict with scenario context',
  'Prediction result',
  async c => c.json(await predictWithScenarioContext())
);

registerGet(
  '/tabular-orchestration/predict-inline-context',
  'Tabular Orchestration',
  'Predict with inline context',
  'Prediction result',
  async c => c.json(await predictWithInlineContext())
);

/* ── TabPFN ─────────────────────────────────────────────────────────────── */

registerGet(
  '/tabpfn/predict',
  'TabPFN',
  'Predict classification',
  'Prediction result',
  async c => c.text(JSON.stringify(await predictClassification(), null, 2))
);

registerGet(
  '/tabpfn/predict-string-features',
  'TabPFN',
  'Predict with string features',
  'Formatted prediction table',
  async c => {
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

    return c.text([...trainLines, ...testLines].join('\n'));
  }
);

/* ── OpenAPI docs ───────────────────────────────────────────────────────── */

app.doc('/openapi.json', {
  openapi: '3.1.0',
  info: {
    title: 'SAP AI SDK Sample Server',
    version: '1.0.0',
    description:
      'Sample endpoints demonstrating SAP AI SDK capabilities: foundation models, OpenAI Realtime, orchestration, LangChain, document grounding, prompt registry, LLM batch, RPT, tabular orchestration, and TabPFN.'
  }
});

app.get('/docs', swaggerUI({ url: '/openapi.json' }));

/* ── server ─────────────────────────────────────────────────────────────── */

const server = serve(
  { fetch: (req, env) => app.fetch(req, env), port },
  info => {
    console.log(`Server running at http://localhost:${info.port}`);
  }
);

server.on('error', (error: Error) => {
  console.error(`Failed to start server on port ${port}`, error);
  process.exit(1);
});

attachRealtimeWs(server as Server);
