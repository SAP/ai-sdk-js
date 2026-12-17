import { Readable } from 'node:stream';
import { json } from 'node:stream/consumers';

import { executeHttpRequest } from '@sap-cloud-sdk/http-client';
import {
  ErrorWithCause,
  mergeIgnoreCase,
  pickValueIgnoreCase,
  removeLeadingSlashes,
  removeTrailingSlashes
} from '@sap-cloud-sdk/util';

import { getAiCoreDestination } from './context.ts';

import type { HttpDestinationOrFetchOptions } from '@sap-cloud-sdk/connectivity';
import type {
  HttpRequestConfig,
  HttpResponse
} from '@sap-cloud-sdk/http-client';

/**
 * The type for parameters in custom request configuration.
 */
export type CustomRequestConfig = Pick<
  HttpRequestConfig,
  | 'headers'
  | 'params'
  | 'middleware'
  | 'maxContentLength'
  | 'proxy'
  | 'httpAgent'
  | 'httpsAgent'
  | 'parameterEncoder'
  | 'signal'
> &
  Record<string, any>;

/**
 * The options to call an endpoint.
 */
export interface EndpointOptions {
  /**
   * The specific endpoint to call.
   */
  url: string;
  /**
   * The API version to use.
   */
  apiVersion?: string;
  /**
   * The resource group to use.
   */
  resourceGroup?: string;
}

/**
 * A replacer function for JSON.stringify that handles Set and Map objects.
 * @param _key - The key of the property being processed.
 * @param value - The value of the property being processed.
 * @returns The processed value.
 * @internal
 */
function jsonStringReplacer(_key: string, value: any) {
  if (value instanceof Set) {
    return [...value];
  }
  if (value instanceof Map) {
    return Object.fromEntries(value);
  }
  return value;
}

/**
 * Executes a request to the AI Core service.
 * @param endpointOptions - The options to call an endpoint.
 * @param data - The input parameters for the request.
 * @param requestConfig - The request configuration.
 * @param destination - The destination to use for the request.
 * @returns The {@link HttpResponse} from the AI Core service.
 */
export async function executeRequest(
  endpointOptions: EndpointOptions,
  data: any,
  requestConfig?: CustomRequestConfig,
  destination?: HttpDestinationOrFetchOptions
): Promise<HttpResponse> {
  const aiCoreDestination = await getAiCoreDestination(destination);
  const { url, apiVersion, resourceGroup = 'default' } = endpointOptions;

  const mergedRequestConfig = {
    ...mergeWithDefaultRequestConfig(apiVersion, resourceGroup, requestConfig),
    data:
      data instanceof FormData || data instanceof Blob
        ? data
        : JSON.stringify(data, jsonStringReplacer)
  };

  try {
    const response = await executeHttpRequest(
      { ...aiCoreDestination, url: getTargetUrl(aiCoreDestination.url, url) },
      mergedRequestConfig,
      {
        fetchCsrfToken: false
      }
    );
    return response;
  } catch (error: any) {
    if (requestConfig?.signal?.aborted) {
      throw new ErrorWithCause('Request aborted.', error);
    }
    // TODO: remove this after the axios issue (https://github.com/axios/axios/issues/6468) has been fixed.
    await handleStreamError(error);
    throw new ErrorWithCause(
      `Request failed with status code ${error.status}.`,
      error
    );
  }
}

async function handleStreamError(error: any) {
  if (error.response?.data && error.config.responseType === 'stream') {
    const readable = Readable.from(error.response.data);
    error.response.data = await json(readable);
  }
}

/**
 * Executes a `GET` against a server-supplied `Location` path, resolved against the AI Core
 * destination origin. A relative `Location` (the context-registry / grounding form, already
 * including the `/v2` prefix) stays same-origin by construction; an absolute `Location` pointing
 * at a different origin is rejected so destination credentials are never forwarded off-host.
 *
 * Unlike {@link executeRequest} this does NOT run the path through {@link getTargetUrl} (which
 * would prepend a second `/v2`) — the `Location` is used verbatim once resolved.
 * @param location - The `Location` header value from a `202` response.
 * @param requestConfig - Request configuration (headers — carry `AI-Resource-Group` here — signal, middleware).
 * @param destination - The destination to use for the request.
 * @returns The {@link HttpResponse} from the status endpoint.
 * @internal
 */
export async function executeLocationRequest(
  location: string,
  requestConfig?: CustomRequestConfig,
  destination?: HttpDestinationOrFetchOptions
): Promise<HttpResponse> {
  const aiCoreDestination = await getAiCoreDestination(destination);
  const base = new URL(aiCoreDestination.url);
  const target = new URL(location, base);
  if (target.origin !== base.origin) {
    throw new Error(
      `Refusing to poll a cross-origin Location: ${target.origin} is not ${base.origin}.`
    );
  }
  // Drop any userinfo the server may have embedded; auth comes from the destination.
  target.username = '';
  target.password = '';

  const mergedRequestConfig: HttpRequestConfig = {
    ...mergeWithDefaultRequestConfig(undefined, 'default', requestConfig),
    method: 'get'
  };

  try {
    return await executeHttpRequest(
      { ...aiCoreDestination, url: target.href },
      mergedRequestConfig,
      { fetchCsrfToken: false }
    );
  } catch (error: any) {
    if (requestConfig?.signal?.aborted) {
      throw new ErrorWithCause('Request aborted.', error);
    }
    throw new ErrorWithCause(
      `Request failed with status code ${error.status}.`,
      error
    );
  }
}

function mergeWithDefaultRequestConfig(
  apiVersion?: string,
  resourceGroup?: string,
  requestConfig?: CustomRequestConfig
): HttpRequestConfig {
  const defaultConfig: HttpRequestConfig = {
    method: 'post',
    headers: {
      'content-type': 'application/json',
      'ai-resource-group': resourceGroup
    },
    params: apiVersion ? { 'api-version': apiVersion } : {},
    // Do not cap request/response size for AI Core: prompts and completions can be
    // large. No-op on the current http adapter (axios defaults both to -1 = unlimited),
    // but keeps the intent explicit and safe under a fetch adapter.
    maxContentLength: Number.POSITIVE_INFINITY,
    maxBodyLength: Number.POSITIVE_INFINITY
  };

  const mergedHeaders = mergeIgnoreCase(
    defaultConfig.headers,
    requestConfig?.headers
  );

  // merge 'ai-client-type' header value with custom client type if needed
  const aiClientType = [
    'AI SDK JavaScript',
    pickValueIgnoreCase(requestConfig?.headers, 'ai-client-type')
  ]
    .filter(Boolean)
    .join(', ');

  return {
    ...defaultConfig,
    ...requestConfig,
    headers: {
      ...mergeIgnoreCase(mergedHeaders, {
        'ai-client-type': aiClientType
      })
    },
    params: mergeIgnoreCase(defaultConfig.params, requestConfig?.params)
  };
}

/**
 * Get target url with endpoint path appended.
 * Append path `v2` if the url contains empty pathname `/`.
 * @param url - The url, e.g., `http://example.com` or `http://example.com:8000/abc`.
 * @param endpointPath - The path to the endpoint, e.g., `/some/endpoint`.
 * @returns Target url combining the url and endpoint path.
 * @internal
 */
export function getTargetUrl(url: string, endpointPath: string): string {
  // Remove the last trailing slash
  url = removeTrailingSlashes(url);
  // Remove the first leading slashes
  endpointPath = removeLeadingSlashes(endpointPath);

  const urlObj = new URL(url);
  if (urlObj.pathname === '/') {
    return url + '/v2/' + endpointPath;
  }
  return url + '/' + endpointPath;
}
