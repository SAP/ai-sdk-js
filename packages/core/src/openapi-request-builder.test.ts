import nock from 'nock';

import {
  mockClientCredentialsGrantCall,
  aiCoreDestination
} from '../../../test-util/mock-http.ts';
import * as httpClient from './http-client.ts';
import { OpenApiRequestBuilder } from './openapi-request-builder.ts';

describe('OpenApiRequestBuilder', () => {
  beforeEach(() => {
    mockClientCredentialsGrantCall();
  });

  afterEach(() => {
    nock.cleanAll();
    vi.restoreAllMocks();
  });

  it('should support custom request config with headers', async () => {
    const mockResponse = { completion: 'some test completion' };
    const mockRequest = { prompt: 'some test prompt' };

    const scope = nock(aiCoreDestination.url)
      .matchHeader('x-custom-header', 'custom-value')
      .post('/v2/some/endpoint', mockRequest)
      .query({ 'api-version': 'mock-api-version' })
      .reply(200, mockResponse);

    const builder = new OpenApiRequestBuilder('post', '/some/endpoint', {
      queryParameters: { 'api-version': 'mock-api-version' },
      body: mockRequest
    });

    const response = await builder.execute(undefined, {
      headers: {
        'x-custom-header': 'custom-value'
      }
    });

    expect(scope.isDone()).toBe(true);
    expect(response).toEqual(mockResponse);
  });

  it('should execute executeRaw with custom request config', async () => {
    const mockResponse = { completion: 'some test completion' };
    const mockRequest = { prompt: 'some test prompt' };

    const scope = nock(aiCoreDestination.url)
      .matchHeader('x-billing-id', '12345')
      .post('/v2/some/endpoint', mockRequest)
      .query({ 'api-version': 'mock-api-version' })
      .reply(200, mockResponse, {
        'x-custom-response-header': 'response-value'
      });

    const builder = new OpenApiRequestBuilder('post', '/some/endpoint', {
      queryParameters: { 'api-version': 'mock-api-version' },
      body: mockRequest
    });

    const response = await builder.executeRaw(undefined, {
      headers: {
        'x-billing-id': '12345'
      }
    });

    expect(scope.isDone()).toBe(true);
    expect(response.status).toBe(200);
    expect(response.data).toEqual(mockResponse);
    expect(response.headers['x-custom-response-header']).toBe('response-value');
  });

  it('should execute without custom request config', async () => {
    const mockResponse = { completion: 'some test completion' };
    const mockRequest = { prompt: 'some test prompt' };

    const scope = nock(aiCoreDestination.url)
      .post('/v2/some/endpoint', mockRequest)
      .query({ 'api-version': 'mock-api-version' })
      .reply(200, mockResponse);

    const builder = new OpenApiRequestBuilder('post', '/some/endpoint', {
      queryParameters: { 'api-version': 'mock-api-version' },
      body: mockRequest
    });

    const response = await builder.execute();

    expect(scope.isDone()).toBe(true);
    expect(response).toEqual(mockResponse);
  });

  it('forwards custom request options, merges headers case-insensitively, and merges params case-sensitively', async () => {
    const executeRequestSpy = vi.spyOn(httpClient, 'executeRequest');
    const stdoutSpy = vi.spyOn(process.stdout, 'write');
    const scope = nock(aiCoreDestination.url)
      .matchHeader('ai-client-type', 'AI SDK JavaScript, from-execute')
      .matchHeader('x-custom', 'v4')
      .matchHeader('x-spec-only', 'spec')
      .matchHeader('x-builder-only', 'builder')
      .post('/v2/some/endpoint', { prompt: 'test' })
      .query({
        'api-version': 'v5',
        EXTRA: '1',
        extra: '2',
        'spec-only': 'spec'
      })
      .reply(200, { ok: true });

    const builder = new OpenApiRequestBuilder('post', '/some/endpoint', {
      headerParameters: {
        'AI-Client-Type': 'from-spec',
        'X-Custom': 'v1',
        'X-Spec-Only': 'spec'
      },
      queryParameters: { 'api-version': 'v1', 'spec-only': 'spec' },
      body: { prompt: 'test' }
    })
      .addCustomHeaders({ 'x-custom': 'v2', 'x-builder-only': 'builder' })
      .addCustomRequestConfiguration({
        headers: { 'ai-client-type': 'from-builder', 'X-CUSTOM': 'v3' },
        params: { 'api-version': 'v3', EXTRA: '1' },
        timeout: 500
      })
      .addCustomRequestConfiguration({
        params: { 'api-version': 'v4', extra: '2' }
      });

    const response = await builder.execute(undefined, {
      headers: { 'Ai-Client-Type': 'from-execute', 'X-CUSTOM': 'v4' },
      params: { 'api-version': 'v5' }
    });

    expect(response).toEqual({ ok: true });
    expect(executeRequestSpy).toHaveBeenCalledWith(
      { url: '/some/endpoint' },
      { prompt: 'test' },
      expect.objectContaining({ timeout: 500 }),
      undefined
    );
    expect(stdoutSpy.mock.calls.map(c => String(c[0])).join('')).not.toContain(
      'will be removed'
    );
    expect(scope.isDone()).toBe(true);
  });

  it('forwards headers and params from repeated builder configuration without execute overrides', async () => {
    const scope = nock(aiCoreDestination.url)
      .matchHeader('x-custom', 'v3')
      .get('/v2/some/endpoint')
      .query({ 'api-version': 'v3', extra: '1' })
      .reply(200, { ok: true });

    const builder = new OpenApiRequestBuilder('get', '/some/endpoint', {
      headerParameters: { 'X-Custom': 'v1' },
      queryParameters: { 'api-version': 'v1' }
    })
      .addCustomRequestConfiguration({
        headers: { 'x-custom': 'v2' },
        params: { 'api-version': 'v2', extra: '1' }
      })
      .addCustomRequestConfiguration({
        headers: { 'X-CUSTOM': 'v3' },
        params: { 'api-version': 'v3' }
      });

    const response = await builder.executeRaw();

    expect(response.status).toBe(200);
    expect(response.data).toEqual({ ok: true });
    expect(scope.isDone()).toBe(true);
  });

  it('resourceGroup() returns the configured AI-Resource-Group header', async () => {
    const builder = new OpenApiRequestBuilder('post', '/some/endpoint', {});
    builder.addCustomHeaders({ 'AI-Resource-Group': 'my-group' });
    expect(await builder.resourceGroup()).toBe('my-group');
  });

  it('resourceGroup() returns undefined when no resource group is set', async () => {
    const builder = new OpenApiRequestBuilder('post', '/some/endpoint', {});
    expect(await builder.resourceGroup()).toBeUndefined();
  });
});
