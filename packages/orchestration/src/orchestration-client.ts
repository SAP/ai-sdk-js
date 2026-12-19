import { getOrchestrationDeploymentId } from '@sap-ai-sdk/ai-api/internal.js';
import { executeRequest } from '@sap-ai-sdk/core';
import { RegistryControllerPromptControllerCreateUpdatePromptTemplateBody } from '@sap-ai-sdk/prompt-registry/internal.js';
import { createLogger } from '@sap-cloud-sdk/util';

import yaml from 'yaml';

import { OrchestrationResponse } from './orchestration-response.ts';
import { OrchestrationStreamResponse } from './orchestration-stream-response.ts';
import { OrchestrationStream } from './orchestration-stream.ts';
import {
  isConfigReference,
  isOrchestrationModuleConfigList,
  assertIsOrchestrationModuleConfigList
} from './orchestration-types.ts';
import {
  constructCompletionPostRequest,
  constructCompletionPostRequestFromJsonModuleConfig,
  constructCompletionPostRequestFromConfigReference
} from './util/index.ts';

import type {
  DeploymentIdConfig,
  ResourceGroupConfig
} from '@sap-ai-sdk/ai-api/internal.js';
import type { HttpDestinationOrFetchOptions } from '@sap-cloud-sdk/connectivity';
import type {
  HttpResponse,
  CustomRequestConfig
} from '@sap-cloud-sdk/http-client';
import type { Xor } from '@sap-cloud-sdk/util';

import type { TemplatingChatMessage } from './client/api/schema/index.ts';
import type { OrchestrationStreamChunkResponse } from './orchestration-stream-chunk-response.ts';
import type {
  StreamOptions,
  StreamOptionsWithoutOverrides
} from './orchestration-streaming-types.ts';
import type {
  OrchestrationModuleConfig,
  OrchestrationModuleConfigList,
  OrchestrationConfigRefById,
  OrchestrationConfigRefByName,
  ChatCompletionRequest,
  RequestOptions,
  OrchestrationRequestHeaders
} from './orchestration-types.ts';

const logger = createLogger({
  package: 'orchestration',
  messageContext: 'orchestration-client'
});

/**
 * Client for the SAP AI Core Orchestration Service.
 * @remarks
 * The configuration (model, parameters, tools, etc.) is fixed at construction time.
 * To use different model parameters or tools for a specific request,
 * create a new `OrchestrationClient` instance with the desired configuration.
 */
export class OrchestrationClient {
  private config:
    | string
    | Xor<
        OrchestrationConfigRefById,
        Xor<OrchestrationConfigRefByName, OrchestrationModuleConfig>
      >
    | OrchestrationModuleConfigList;
  private parsedJsonConfig?: Record<string, any>;
  private deploymentConfig?: ResourceGroupConfig | DeploymentIdConfig;
  private destination?: HttpDestinationOrFetchOptions;

  /* oxlint-disable typescript/unified-signatures -- separate overloads improve discoverability and per-variant JSDoc */
  /**
   * Creates an instance of the orchestration client with an inline module configuration.
   * @param config - A single orchestration module configuration.
   * @param deploymentConfig - Deployment configuration.
   * @param destination - The destination to use for the request.
   */
  constructor(
    config: OrchestrationModuleConfig,
    deploymentConfig?: ResourceGroupConfig | DeploymentIdConfig,
    destination?: HttpDestinationOrFetchOptions
  );

  /**
   * Creates an instance of the orchestration client referencing a stored configuration by its unique ID.
   * @param configRef - An object with the configuration `id`.
   * @param deploymentConfig - Deployment configuration.
   * @param destination - The destination to use for the request.
   */
  constructor(
    configRef: OrchestrationConfigRefById,
    deploymentConfig?: ResourceGroupConfig | DeploymentIdConfig,
    destination?: HttpDestinationOrFetchOptions
  );
  /**
   * Creates an instance of the orchestration client referencing a stored configuration by scenario, name and version.
   * @param configRef - An object with `scenario`, `name`, and `version`.
   * @param deploymentConfig - Deployment configuration.
   * @param destination - The destination to use for the request.
   */
  constructor(
    configRef: OrchestrationConfigRefByName,
    deploymentConfig?: ResourceGroupConfig | DeploymentIdConfig,
    destination?: HttpDestinationOrFetchOptions
  );
  /**
   * Creates an instance of the orchestration client with a JSON string configuration.
   * @param config - A JSON string obtained from AI Launchpad.
   * @param deploymentConfig - Deployment configuration.
   * @param destination - The destination to use for the request.
   */
  constructor(
    config: string,
    deploymentConfig?: ResourceGroupConfig | DeploymentIdConfig,
    destination?: HttpDestinationOrFetchOptions
  );
  /**
   * Creates an instance of the orchestration client with an inline module configuration.
   * @param config - A list for module fallback (tries each config in order until one succeeds).
   * @param deploymentConfig - Deployment configuration.
   * @param destination - The destination to use for the request.
   */
  constructor(
    configs: OrchestrationModuleConfigList,
    deploymentConfig?: ResourceGroupConfig | DeploymentIdConfig,
    destination?: HttpDestinationOrFetchOptions
  );
  constructor(
    config:
      | string
      | Xor<
          OrchestrationConfigRefById,
          Xor<OrchestrationConfigRefByName, OrchestrationModuleConfig>
        >
      | OrchestrationModuleConfigList,
    deploymentConfig?: ResourceGroupConfig | DeploymentIdConfig,
    destination?: HttpDestinationOrFetchOptions
  );
  /* oxlint-enable typescript/unified-signatures */
  constructor(
    config:
      | string
      | Xor<
          OrchestrationConfigRefById,
          Xor<OrchestrationConfigRefByName, OrchestrationModuleConfig>
        >
      | OrchestrationModuleConfigList,
    deploymentConfig?: ResourceGroupConfig | DeploymentIdConfig,
    destination?: HttpDestinationOrFetchOptions
  ) {
    this.config = config;
    this.deploymentConfig = deploymentConfig;
    this.destination = destination;
    if (typeof config === 'string') {
      this.parsedJsonConfig = this.parseJsonConfig(config);
    } else if (Array.isArray(config)) {
      assertIsOrchestrationModuleConfigList(config);
      this.config = this.parseModuleConfigList(config);
    } else if (!isConfigReference(config)) {
      this.config = this.parseTemplatingModule(config);
    }
  }

  /**
   * Send a chat completion request to the orchestration service.
   * @param request - Request containing messages, placeholder values, and message history.
   * @param requestConfig - Additional request configuration. Use `requestConfig.headers` to pass service-specific headers:
   * - `AI-Object-Store-Secret-Name`: Name of the object store secret used by the feedback service.
   * @returns The orchestration service response.
   */
  async chatCompletion(
    request?: ChatCompletionRequest,
    requestConfig?: CustomRequestConfig & {
      headers?: OrchestrationRequestHeaders;
    }
  ): Promise<OrchestrationResponse> {
    requestConfig?.signal?.throwIfAborted();
    if (isConfigReference(this.config) && request?.messages?.length) {
      logger.debug(
        'Messages provided with an orchestration config reference will be sent as messages_history.'
      );
    }
    const response = await this.executeRequest({
      request,
      requestConfig,
      stream: false
    });
    return new OrchestrationResponse(response);
  }

  /**
   * Create a streaming chat completion request to the orchestration service.
   * @param request - Request containing messages, placeholder values, and message history.
   * @param signal - An abort signal to cancel the request.
   * @param options - Streaming options, e.g., for input/output filtering.
   * @param requestConfig - Additional request configuration. Use `requestConfig.headers` to pass service-specific headers:
   * - `AI-Object-Store-Secret-Name`: Name of the object store secret used by the feedback service.
   * @returns The orchestration stream response.
   */
  async stream(
    request?: ChatCompletionRequest,
    signal?: AbortSignal,
    options?: StreamOptions,
    requestConfig?: CustomRequestConfig & {
      headers?: OrchestrationRequestHeaders;
    }
  ): Promise<OrchestrationStreamResponse<OrchestrationStreamChunkResponse>> {
    const controller = new AbortController();
    if (signal) {
      signal.throwIfAborted();
      signal.addEventListener('abort', () => {
        controller.abort();
      });
    }

    try {
      if (typeof this.config === 'string' && options) {
        logger.warn(
          'Stream options are not supported when using a JSON module config.'
        );
      }
      if (isConfigReference(this.config)) {
        if (options) {
          logger.warn(
            'Request-level stream options (promptTemplating, outputFiltering, global, and overrides) are ignored when using an orchestration config reference. Configure supported streaming settings via OrchestrationConfigRef.config or in the stored orchestration configuration. Per-fallback stream overrides are not supported for config references.'
          );
        }
        if (request?.messages?.length) {
          logger.debug(
            'Messages provided with an orchestration config reference will be sent as messages_history.'
          );
        }
      }

      return await this.createStreamResponse(
        {
          request,
          requestConfig,
          stream: true,
          streamOptions: options
        },
        controller
      );
    } catch (error) {
      controller.abort();
      throw error;
    }
  }

  private async executeRequest(options: RequestOptions): Promise<HttpResponse> {
    const { request, requestConfig, stream, streamOptions } = options;

    const body =
      typeof this.config === 'string'
        ? constructCompletionPostRequestFromJsonModuleConfig(
            this.parsedJsonConfig!,
            request,
            stream
          )
        : isConfigReference(this.config)
          ? constructCompletionPostRequestFromConfigReference(
              this.config,
              request,
              stream
            )
          : isOrchestrationModuleConfigList(this.config)
            ? constructCompletionPostRequest(
                this.config,
                request,
                stream,
                streamOptions
              )
            : constructCompletionPostRequest(
                this.config,
                request,
                stream,
                streamOptions as StreamOptionsWithoutOverrides | undefined
              );

    const deploymentId = await getOrchestrationDeploymentId(
      this.deploymentConfig || {},
      this.destination
    );

    if (!deploymentId) {
      throw new Error('Failed to resolve deployment ID');
    }

    const response = await executeRequest(
      {
        url: `/inference/deployments/${deploymentId}/v2/completion`,
        ...this.deploymentConfig
      },
      body,
      requestConfig,
      this.destination
    );

    // Log summary when fallbacks were used
    if (response.data?.intermediate_failures) {
      const failureCount = response.data.intermediate_failures.length;
      const successModel = response.data.final_result?.model;
      logger.info(
        `Orchestration used ${failureCount} fallback(s) before success${successModel ? `. Succeeded with model: ${successModel}` : ''}.`
      );
    }

    return response;
  }

  private async createStreamResponse(
    options: RequestOptions,
    controller: AbortController
  ): Promise<OrchestrationStreamResponse<OrchestrationStreamChunkResponse>> {
    const streamResponse = await this.executeRequest({
      ...options,
      requestConfig: {
        ...options.requestConfig,
        responseType: 'stream',
        signal: controller.signal
      }
    });

    const response =
      new OrchestrationStreamResponse<OrchestrationStreamChunkResponse>(
        streamResponse
      );

    const stream = OrchestrationStream._create(streamResponse, controller);
    response.stream = stream
      ._pipe(OrchestrationStream._processChunk)
      ._pipe(
        OrchestrationStream._processOrchestrationStreamChunkResponse,
        response
      )
      ._pipe(OrchestrationStream._processStreamEnd, response);

    return response;
  }

  /**
   * Parse and validate a JSON string configuration.
   * @param config - The JSON string to parse.
   * @returns The parsed configuration object.
   */
  private parseJsonConfig(config: string): Record<string, any> {
    try {
      return JSON.parse(config);
    } catch (error) {
      throw new Error(`Could not parse JSON: ${String(error)}`, {
        cause: error
      });
    }
  }

  /**
   * Parse and merge templating into the config object.
   * @param config - The orchestration module configuration with templating either as object or string.
   * @returns The updated and merged orchestration module configuration.
   * @throws Error if the YAML parsing fails or if the parsed object does not conform to the expected schema.
   */
  private parseAndMergeTemplating(
    config: OrchestrationModuleConfig
  ): OrchestrationModuleConfig {
    let parsedObject;
    if (
      typeof config.promptTemplating.prompt === 'string' &&
      !config.promptTemplating.prompt.trim()
    ) {
      throw new Error('Templating YAML string must be non-empty.');
    }
    try {
      parsedObject = yaml.parse(config.promptTemplating.prompt as string);
    } catch (error) {
      throw new Error(`Error parsing YAML: ${String(error)}`, { cause: error });
    }

    const result =
      RegistryControllerPromptControllerCreateUpdatePromptTemplateBody.safeParse(
        parsedObject
      );
    if (!result.success) {
      throw new Error(
        `Prompt Template YAML does not conform to the defined type. Validation errors: ${result.error}`
      );
    }
    const { template, defaults, response_format, tools } = result.data.spec;
    return {
      ...config,
      promptTemplating: {
        ...config.promptTemplating,
        prompt: {
          template: template as TemplatingChatMessage,
          ...(defaults && { defaults: defaults as Record<string, string> }),
          ...(response_format && { response_format }),
          ...(tools && { tools })
        }
      }
    };
  }

  /**
   * Parse a single orchestration module config, handling YAML prompt templates.
   * @param config - The orchestration module configuration.
   * @returns The parsed configuration.
   */
  private parseTemplatingModule(
    config: OrchestrationModuleConfig
  ): OrchestrationModuleConfig {
    return typeof config.promptTemplating.prompt === 'string'
      ? this.parseAndMergeTemplating(config)
      : config;
  }

  /**
   * Parse and validate a list of orchestration module configs for fallback.
   * @param config - The array of configurations.
   * @returns The validated and parsed configuration list.
   * @throws {Error} If the array is empty or contains invalid elements.
   */
  private parseModuleConfigList(
    config: OrchestrationModuleConfigList
  ): OrchestrationModuleConfigList {
    // Validate and assert it's a proper config list (throws if invalid)
    assertIsOrchestrationModuleConfigList(config);

    // Parse each config in the list
    const parsedConfigs = (config as OrchestrationModuleConfig[]).map(c =>
      this.parseTemplatingModule(c)
    ) as OrchestrationModuleConfigList;

    // Warn about duplicate models in fallback chain
    const models = parsedConfigs.map(c => c.promptTemplating.model.name);
    const uniqueModels = new Set(models);
    if (uniqueModels.size < models.length) {
      logger.warn(
        `Fallback configurations contain duplicate models: [${models.join(', ')}]. ` +
          'Consider using different models for meaningful fallback behavior.'
      );
    }

    return parsedConfigs;
  }
}
