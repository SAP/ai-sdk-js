import nock from 'nock';

import {
  mockClientCredentialsGrantCall,
  aiCoreDestination,
  mockDestination
} from '../../../test-util/mock-http.ts';
import {
  executeLocationRequest,
  executeRequest,
  getTargetUrl
} from './http-client.ts';
describe('http-client', () => {
  beforeEach(() => {
    mockClientCredentialsGrantCall();
  });

  afterEach(() => {
    nock.cleanAll();
  });

  it('adds ai-client-type header', async () => {
    const scope = nock(aiCoreDestination.url, {
      reqheaders: {
        'ai-client-type': 'AI SDK JavaScript'
      }
    })
      .post('/v2/some/endpoint')
      .reply(200);

    await executeRequest({ url: '/some/endpoint' }, { prompt: 'test' });
    expect(scope.isDone()).toBe(true);
  });

  it('adds ai-client-type header, when there is a custom ai-client-type header', async () => {
    const scope = nock(aiCoreDestination.url, {
      reqheaders: {
        'ai-client-type': 'AI SDK JavaScript, custom client'
      }
    })
      .post('/v2/some/endpoint')
      .reply(200);

    await executeRequest(
      { url: '/some/endpoint' },
      { prompt: 'test' },
      { headers: { 'AI-client-type': 'custom client' } }
    );
    expect(scope.isDone()).toBe(true);
  });

  it('should execute a request to the AI Core service', async () => {
    const mockPrompt = { prompt: 'some test prompt' };
    const mockPromptResponse = { completion: 'some test completion' };

    const scope = nock(aiCoreDestination.url, {
      reqheaders: {
        'ai-resource-group': 'default',
        'ai-client-type': 'AI SDK JavaScript'
      }
    })
      .post('/v2/some/endpoint', mockPrompt)
      .query({ 'api-version': 'mock-api-version' })
      .reply(200, mockPromptResponse);

    const res = await executeRequest(
      { url: '/some/endpoint', apiVersion: 'mock-api-version' },
      mockPrompt
    );
    expect(scope.isDone()).toBe(true);
    expect(res.status).toBe(200);
    expect(res.data).toEqual(mockPromptResponse);
  });

  it('should execute a request to the AI Core service with a custom resource group', async () => {
    const mockPrompt = { prompt: 'some test prompt' };
    const mockPromptResponse = { completion: 'some test completion' };

    const scope = nock(aiCoreDestination.url, {
      reqheaders: {
        'ai-resource-group': 'custom-resource-group',
        'ai-client-type': 'AI SDK JavaScript'
      }
    })
      .post('/v2/some/endpoint', mockPrompt)
      .query({ 'api-version': 'mock-api-version' })
      .reply(200, mockPromptResponse);

    const res = await executeRequest(
      {
        url: '/some/endpoint',
        apiVersion: 'mock-api-version',
        resourceGroup: 'custom-resource-group'
      },
      mockPrompt
    );
    expect(scope.isDone()).toBe(true);
    expect(res.status).toBe(200);
    expect(res.data).toEqual(mockPromptResponse);
  });

  it('should execute a request using custom destination', async () => {
    await mockDestination();

    const mockPrompt = { prompt: 'some test prompt' };
    const mockPromptResponse = { completion: 'some test completion' };

    const scope = nock('http://example.com', {
      reqheaders: {
        'ai-resource-group': 'default',
        'ai-client-type': 'AI SDK JavaScript'
      }
    })
      .post('/v2/some/endpoint', mockPrompt)
      .query({ 'api-version': 'mock-api-version' })
      .reply(200, mockPromptResponse);

    const res = await executeRequest(
      { url: '/some/endpoint', apiVersion: 'mock-api-version' },
      mockPrompt,
      {},
      {
        destinationName: 'aicore'
      }
    );
    expect(scope.isDone()).toBe(true);
    expect(res.status).toBe(200);
    expect(res.data).toEqual(mockPromptResponse);
  });

  it('should get correct target url', async () => {
    expect(getTargetUrl('http://example.com', '/some/endpoint')).toBe(
      'http://example.com/v2/some/endpoint'
    );
    expect(getTargetUrl('http://example.com/', '/some/endpoint')).toBe(
      'http://example.com/v2/some/endpoint'
    );
    expect(getTargetUrl('http://example.com/abc', '/some/endpoint')).toBe(
      'http://example.com/abc/some/endpoint'
    );
    expect(getTargetUrl('http://example.com/abc/', '/some/endpoint')).toBe(
      'http://example.com/abc/some/endpoint'
    );
  });

  it('should pass FormData without stringifying', async () => {
    const formData = new FormData();
    formData.append('file', new Blob(['test data']));
    formData.append('config', 'test config');

    const scope = nock(aiCoreDestination.url, {
      reqheaders: {
        'ai-resource-group': 'default',
        'ai-client-type': 'AI SDK JavaScript'
      }
    })
      .post(
        '/v2/upload/endpoint',
        (body: any) => typeof body === 'object' && body !== null
      )
      .query({ 'api-version': 'mock-api-version' })
      .reply(200, { status: 'uploaded' });

    const res = await executeRequest(
      { url: '/upload/endpoint', apiVersion: 'mock-api-version' },
      formData
    );

    expect(scope.isDone()).toBe(true);
    expect(res.status).toBe(200);
    expect(res.data).toEqual({ status: 'uploaded' });
  });

  it('should pass Blob without stringifying', async () => {
    const blob = new Blob(['line1\nline2'], { type: 'text/csv' });

    const scope = nock(aiCoreDestination.url, {
      reqheaders: {
        'ai-resource-group': 'default',
        'ai-client-type': 'AI SDK JavaScript'
      }
    })
      .put(
        '/v2/upload/endpoint',
        body => typeof body === 'string' && body === 'line1\nline2'
      )
      .query({ 'api-version': 'mock-api-version' })
      .reply(200, { status: 'uploaded' });

    const res = await executeRequest(
      { url: '/upload/endpoint', apiVersion: 'mock-api-version' },
      blob,
      { headers: { 'content-type': 'text/csv' }, method: 'put' }
    );

    expect(scope.isDone()).toBe(true);
    expect(res.status).toBe(200);
    expect(res.data).toEqual({ status: 'uploaded' });
  });

  it('should stringify non-FormData objects', async () => {
    const jsonData = { key: 'value', nested: { prop: 'data' } };

    const scope = nock(aiCoreDestination.url, {
      reqheaders: {
        'ai-resource-group': 'default',
        'ai-client-type': 'AI SDK JavaScript'
      }
    })
      .post('/v2/json/endpoint', JSON.stringify(jsonData))
      .query({ 'api-version': 'mock-api-version' })
      .reply(200, { status: 'received' });

    const res = await executeRequest(
      { url: '/json/endpoint', apiVersion: 'mock-api-version' },
      jsonData
    );

    expect(scope.isDone()).toBe(true);
    expect(res.status).toBe(200);
    expect(res.data).toEqual({ status: 'received' });
  });

  it('should stringify Set and Map values', async () => {
    const jsonData = {
      set: new Set(['value1', 'value2']),
      map: new Map([
        ['key1', 'value1'],
        ['key2', 'value2']
      ]),
      setInMap: new Map([['key', new Set(['value'])]]),
      mapInSet: new Set([new Map([['key', 'value']])])
    };

    const scope = nock(aiCoreDestination.url, {
      reqheaders: {
        'ai-resource-group': 'default',
        'ai-client-type': 'AI SDK JavaScript'
      }
    })
      .post('/v2/json/endpoint', {
        set: ['value1', 'value2'],
        map: { key1: 'value1', key2: 'value2' },
        setInMap: { key: ['value'] },
        mapInSet: [{ key: 'value' }]
      })
      .query({ 'api-version': 'mock-api-version' })
      .reply(200, { status: 'received' });

    const res = await executeRequest(
      { url: '/json/endpoint', apiVersion: 'mock-api-version' },
      jsonData
    );

    expect(scope.isDone()).toBe(true);
    expect(res.status).toBe(200);
    expect(res.data).toEqual({ status: 'received' });
  });

  it('executeLocationRequest polls a relative Location against the destination origin (no /v2 doubling)', async () => {
    const path =
      '/v2/lm/document-grounding/vector/collections/abc/creationStatus';
    const scope = nock(aiCoreDestination.url)
      .get(path)
      .reply(200, { status: 'ACTIVE' });

    const res = await executeLocationRequest(path);

    expect(scope.isDone()).toBe(true);
    expect(res.data).toEqual({ status: 'ACTIVE' });
  });

  it('executeLocationRequest rejects a cross-origin Location', async () => {
    await expect(
      executeLocationRequest('https://evil.example.com/v2/x')
    ).rejects.toThrow(/cross-origin/i);
  });
});
