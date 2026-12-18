import { Readable } from 'node:stream';

import { createLogger } from '@sap-cloud-sdk/util';

import { parseFileToString } from '../../../test-util/mock-http.ts';
import { OrchestrationStreamResponse } from './orchestration-stream-response.ts';
import { OrchestrationStream } from './orchestration-stream.ts';

import type { HttpResponse } from '@sap-cloud-sdk/http-client';

import type { CompletionPostResponseStreaming } from './client/api/schema/index.ts';

describe('Orchestration chat completion stream', () => {
  let originalChatCompletionStream: OrchestrationStream<CompletionPostResponseStreaming>;
  const emptyHttpResponse: HttpResponse = {
    data: {},
    status: 200,
    statusText: 'OK',
    request: {},
    headers: {},
    config: {}
  };

  beforeEach(async () => {
    const rawChunksString = await parseFileToString(
      'orchestration',
      'orchestration-chat-completion-stream-chunks.txt'
    );
    originalChatCompletionStream = OrchestrationStream._create(
      {
        ...emptyHttpResponse,
        data: Readable.from([Buffer.from(rawChunksString, 'utf-8')]),
        headers: { 'content-type': 'text/event-stream' }
      },
      new AbortController()
    );
  });

  it('should wrap the raw chunk', async () => {
    let output = '';
    const asyncGenerator = OrchestrationStream._processChunk(
      originalChatCompletionStream
    );
    for await (const chunk of asyncGenerator) {
      expect(chunk).toBeDefined();
      output += chunk.getDeltaContent() ?? '';
    }
    expect(output).toMatchSnapshot();
  });

  it('should process the finish reasons', async () => {
    const logger = createLogger({
      package: 'orchestration',
      messageContext: 'stream-util'
    });
    const debugSpy = vi.spyOn(logger, 'debug');
    const asyncGeneratorChunk = OrchestrationStream._processChunk(
      originalChatCompletionStream
    );
    const asyncGeneratorFinishReason =
      OrchestrationStream._processOrchestrationStreamChunkResponse(
        new OrchestrationStream(
          () => asyncGeneratorChunk,
          new AbortController()
        ),
        new OrchestrationStreamResponse(emptyHttpResponse)
      );

    for await (const chunk of asyncGeneratorFinishReason) {
      expect(chunk).toBeDefined();
    }
    expect(debugSpy).toHaveBeenCalledWith('Choice 0: Stream finished.');
  });

  it('should process the token usage', async () => {
    const logger = createLogger({
      package: 'orchestration',
      messageContext: 'stream-util'
    });
    const debugSpy = vi.spyOn(logger, 'debug');
    const asyncGeneratorChunk = OrchestrationStream._processChunk(
      originalChatCompletionStream
    );
    const asyncGeneratorTokenUsage =
      OrchestrationStream._processOrchestrationStreamChunkResponse(
        new OrchestrationStream(
          () => asyncGeneratorChunk,
          new AbortController()
        ),
        new OrchestrationStreamResponse(emptyHttpResponse)
      );

    for await (const chunk of asyncGeneratorTokenUsage) {
      expect(chunk).toBeDefined();
    }
    expect(debugSpy).toHaveBeenCalledWith(
      expect.stringContaining('Token usage:')
    );
  });

  it('should transform the original stream to string stream', async () => {
    const asyncGeneratorChunk = OrchestrationStream._processChunk(
      originalChatCompletionStream
    );
    const chunkStream = new OrchestrationStream(
      () => asyncGeneratorChunk,
      new AbortController()
    );

    let output = '';
    for await (const chunk of chunkStream.toContentStream()) {
      expect(typeof chunk).toBe('string');
      output += chunk;
    }
    expect(output).toMatchSnapshot();
  });

  it('should not read from the stream in any way before streaming starts', async () => {
    const mockNext = vi.fn<() => void>();
    async function* mockIterator(): AsyncGenerator<any> {
      mockNext();
      yield* originalChatCompletionStream;
    }

    const stream = new OrchestrationStream(mockIterator, new AbortController());

    expect(mockNext).not.toHaveBeenCalled();

    const iterator = stream[Symbol.asyncIterator]();
    await iterator.next();

    expect(mockNext).toHaveBeenCalledTimes(1);
  });
});
