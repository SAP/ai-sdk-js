import { OpenApiRequestBuilder as CloudSDKOpenApiRequestBuilder } from '@sap-cloud-sdk/openapi';
import { mergeIgnoreCase, pickValueIgnoreCase } from '@sap-cloud-sdk/util';

import { executeRequest } from './http-client.ts';

import type { HttpDestinationOrFetchOptions } from '@sap-cloud-sdk/connectivity';
import type { HttpResponse } from '@sap-cloud-sdk/http-client';

import type { CustomRequestConfig } from './http-client.ts';

/**
 * Request builder for OpenAPI requests.
 * @template ResponseT - Type of the response for the request.
 */
export class OpenApiRequestBuilder<
  ResponseT
> extends CloudSDKOpenApiRequestBuilder<ResponseT> {
  private customParams?: Record<string, any>;

  /**
   * Add custom request configuration to the request.
   * @param customRequestConfiguration - Key-value pairs denoting additional custom request configuration options to be set in the request.
   * @returns The request builder itself, to facilitate method chaining.
   */
  addCustomRequestConfiguration(
    customRequestConfiguration: CustomRequestConfig
  ): this {
    const { headers, params, ...rest } = customRequestConfiguration;
    if (headers) {
      this.addCustomHeaders(headers);
    }
    if (params) {
      this.customParams = mergeIgnoreCase(this.customParams, params);
    }
    if (Object.keys(rest).length) {
      super.addCustomRequestConfiguration(rest);
    }
    return this;
  }

  /**
   * Execute request and get the response data. Use this to conveniently access the data of a service without technical information about the response.
   * @param destination - The destination to execute the request against.
   * @param requestConfig - Custom request configuration.
   * @returns A promise resolving to an HttpResponse.
   */
  async executeRaw(
    destination?: HttpDestinationOrFetchOptions,
    requestConfig?: CustomRequestConfig
  ): Promise<HttpResponse> {
    const { url, data, ...rest } = await this.requestConfig();
    const mergedParams = [
      rest.params?.requestConfig,
      rest.params?.custom,
      this.customParams,
      requestConfig?.params
    ].reduce<Record<string, any>>(
      (acc, layer) => mergeIgnoreCase(acc, layer),
      {}
    );
    const mergedHeaders = [
      rest.headers?.requestConfig,
      rest.headers?.custom,
      requestConfig?.headers
    ].reduce<Record<string, any>>(
      (acc, layer) => mergeIgnoreCase(acc, layer),
      {}
    );
    // TODO: Remove explicit url! once we updated the type in the Cloud SDK, since url is always defined.
    return executeRequest(
      { url: url! },
      data,
      {
        ...rest,
        ...requestConfig,
        headers: mergedHeaders,
        params: mergedParams
      },
      destination
    );
  }

  /**
   * Execute request and get the response data. Use this to conveniently access the data of a service without technical information about the response.
   * @param destination - The destination to execute the request against.
   * @param requestConfig - Custom request configuration.
   * @returns A promise resolving to the requested return type.
   */
  async execute(
    destination?: HttpDestinationOrFetchOptions,
    requestConfig?: CustomRequestConfig
  ): Promise<ResponseT> {
    const response = await this.executeRaw(destination, requestConfig);
    if ('data' in response) {
      return response.data;
    }
    throw new Error(
      'Could not access response data. Response was not an axios response.'
    );
  }

  /**
   * The `AI-Resource-Group` header configured on this request, if any. Used by the polling helpers
   * to inherit the trigger's resource group for automatic `Location` polling.
   * @returns The resource group, or undefined when none is set.
   * @internal
   */
  async resourceGroup(): Promise<string | undefined> {
    const { headers } = await this.requestConfig();
    return (
      pickValueIgnoreCase(headers?.custom, 'ai-resource-group') ??
      pickValueIgnoreCase(headers?.requestConfig, 'ai-resource-group')
    );
  }
}
