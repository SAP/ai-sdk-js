import { Readable } from 'node:stream';

import { createLogger } from '@sap-cloud-sdk/util';

import { parseFileToString } from '../../../../test-util/mock-http.ts';
import { AzureOpenAiChatCompletionStream } from './azure-openai-chat-completion-stream.ts';

describe('OpenAI chat completion stream', () => {
  let originalChatCompletionStream: AzureOpenAiChatCompletionStream<any>;

  beforeEach(async () => {
    const rawChunksString = await parseFileToString(
      'foundation-models',
      'azure-openai-chat-completion-stream-chunks.txt'
    );
    originalChatCompletionStream = AzureOpenAiChatCompletionStream._create(
      {
        data: Readable.from([Buffer.from(rawChunksString, 'utf-8')]),
        status: 200,
        statusText: 'OK',
        request: {},
        headers: { 'content-type': 'text/event-stream' },
        config: {}
      },
      new AbortController()
    );
  });

  it('should wrap the raw chunk', async () => {
    let output = '';
    const asyncGenerator = AzureOpenAiChatCompletionStream._processChunk(
      originalChatCompletionStream
    );
    for await (const chunk of asyncGenerator) {
      expect(chunk).toBeDefined();
      output += chunk.getDeltaContent() ?? '';
    }
    expect(output).toEqual('The capital of France is Paris.');
  });

  it('should process the finish reasons', async () => {
    const logger = createLogger({
      package: 'foundation-models',
      messageContext: 'azure-openai-chat-completion-stream'
    });
    const debugSpy = vi.spyOn(logger, 'debug');
    const errorSpy = vi.spyOn(logger, 'error');
    const asyncGeneratorChunk = AzureOpenAiChatCompletionStream._processChunk(
      originalChatCompletionStream
    );
    const asyncGeneratorFinishReason =
      AzureOpenAiChatCompletionStream._processFinishReason(
        new AzureOpenAiChatCompletionStream(
          () => asyncGeneratorChunk,
          new AbortController()
        )
      );

    for await (const chunk of asyncGeneratorFinishReason) {
      expect(chunk).toBeDefined();
    }
    expect(debugSpy).toHaveBeenCalledWith('Choice 0: Stream finished.');
    expect(errorSpy).toHaveBeenCalledTimes(0);
  });

  it('should process the token usage', async () => {
    const logger = createLogger({
      package: 'foundation-models',
      messageContext: 'azure-openai-chat-completion-stream'
    });
    const debugSpy = vi.spyOn(logger, 'debug');
    const asyncGeneratorChunk = AzureOpenAiChatCompletionStream._processChunk(
      originalChatCompletionStream
    );
    const asyncGeneratorTokenUsage =
      AzureOpenAiChatCompletionStream._processTokenUsage(
        new AzureOpenAiChatCompletionStream(
          () => asyncGeneratorChunk,
          new AbortController()
        )
      );

    for await (const chunk of asyncGeneratorTokenUsage) {
      expect(chunk).toBeDefined();
    }
    expect(debugSpy).toHaveBeenCalledWith(
      expect.stringContaining('Token usage:')
    );
  });

  it('should transform the original stream to string stream', async () => {
    const asyncGeneratorChunk = AzureOpenAiChatCompletionStream._processChunk(
      originalChatCompletionStream
    );
    const chunkStream = new AzureOpenAiChatCompletionStream(
      () => asyncGeneratorChunk,
      new AbortController()
    );

    let output = '';
    for await (const chunk of chunkStream.toContentStream()) {
      expect(typeof chunk).toBe('string');
      output += chunk;
    }
    expect(output).toEqual('The capital of France is Paris.');
  });
});
