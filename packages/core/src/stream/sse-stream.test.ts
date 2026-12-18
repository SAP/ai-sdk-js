/* oxlint-disable unicorn/consistent-function-scoping -- Test stream bodies and iterators stay local to their scenarios. */
import { SseStream, _iterSseMessages } from './sse-stream.ts';

import type { HttpResponse } from '@sap-cloud-sdk/http-client';

class TestSseStream<Item> extends SseStream<Item> {
  static create<Item>(
    response: Pick<HttpResponse, 'data'> &
      Partial<Pick<HttpResponse, 'headers'>>,
    controller = new AbortController()
  ): SseStream<Item> {
    return SseStream.transformToSseStream<Item>(
      {
        status: 200,
        headers: { 'content-type': 'text/event-stream' },
        request: {},
        ...response
      },
      controller
    );
  }
}

describe('streaming decoding', () => {
  it('ignores an event without data', async () => {
    async function* body(): AsyncGenerator<Buffer> {
      yield Buffer.from('event: foo\n');
      yield Buffer.from('\n');
    }
    await expect(
      Array.fromAsync(TestSseStream.create({ data: body() }))
    ).resolves.toEqual([]);
  });

  it('decodes multi-byte characters across chunks', async () => {
    async function* body(): AsyncGenerator<Buffer> {
      yield Buffer.from('event: completion\n');
      yield Buffer.from('data: {"content": "');
      // bytes taken from the string 'известни' and arbitrarily split
      // so that some multi-byte characters span multiple chunks
      yield Buffer.from([0xd0]);
      yield Buffer.from([0xb8, 0xd0, 0xb7, 0xd0]);
      yield Buffer.from([
        0xb2, 0xd0, 0xb5, 0xd1, 0x81, 0xd1, 0x82, 0xd0, 0xbd, 0xd0, 0xb8
      ]);
      yield Buffer.from('"}\n');
      yield Buffer.from('\n');
    }

    await expect(
      Array.fromAsync(TestSseStream.create({ data: body() }))
    ).resolves.toEqual([
      { event: 'completion', data: { content: 'известни' } }
    ]);
  });
});

describe('SseStream response validation', () => {
  it('accepts mixed-case parameterized SSE content types and a BOM split across three chunks', async () => {
    async function* body(): AsyncGenerator<Buffer> {
      yield Buffer.from([0xef]);
      yield Buffer.from([0xbb]);
      yield Buffer.from([0xbf]);
      yield Buffer.from('data: {"content":"hello"}\n\n');
    }
    const controller = new AbortController();
    const stream = TestSseStream.create(
      {
        headers: { 'Content-Type': 'Text/Event-Stream; charset=utf-8' },
        data: body()
      },
      controller
    );
    await expect(Array.fromAsync(stream)).resolves.toEqual([
      { content: 'hello' }
    ]);
    expect(controller.signal.aborted).toBe(false);
  });

  it.each([
    {
      label: 'application/json',
      headers: { 'content-type': 'application/json' },
      expectedMessage:
        'Expected a text/event-stream response, got "application/json".'
    },
    {
      label: 'empty string',
      headers: { 'content-type': '' },
      expectedMessage: 'Expected a text/event-stream response, got "".'
    },
    {
      label: 'missing content-type',
      headers: {},
      expectedMessage:
        'Expected a text/event-stream response, but no Content-Type header was present.'
    }
  ])(
    'rejects $label before reading and aborts the controller',
    async ({ headers, expectedMessage }) => {
      const read = vi.fn<() => AsyncGenerator<Buffer>>(async function* () {
        yield Buffer.from('data: {}\n\n');
      });
      const controller = new AbortController();
      const stream = TestSseStream.create(
        {
          headers,
          data: { [Symbol.asyncIterator]: read }
        },
        controller
      );
      await expect(Array.fromAsync(stream)).rejects.toMatchObject({
        cause: { message: expectedMessage }
      });
      expect(read).not.toHaveBeenCalled();
      expect(controller.signal.aborted).toBe(true);
    }
  );

  it('rejects a missing response body', async () => {
    const controller = new AbortController();
    const stream = TestSseStream.create({ data: undefined }, controller);
    await expect(Array.fromAsync(stream)).rejects.toMatchObject({
      cause: { message: 'Attempted to iterate over a response with no body' }
    });
    expect(controller.signal.aborted).toBe(true);
  });
});

describe('SseStream decoding compatibility', () => {
  it('maps all named and unnamed events from one response chunk to SDK items', async () => {
    async function* body(): AsyncGenerator<Buffer> {
      yield Buffer.from(
        'event: foo\ndata: {"foo":true}\n\n' +
          'event: ping\ndata: {"bar":false}\n\n' +
          'data: {"plain":true}\n\n'
      );
    }
    await expect(
      Array.fromAsync(TestSseStream.create({ data: body() }))
    ).resolves.toEqual([
      { event: 'foo', data: { foo: true } },
      { event: 'ping', data: { bar: false } },
      { plain: true }
    ]);
  });

  it('normalizes an empty event name to undefined', async () => {
    async function* body(): AsyncGenerator<string> {
      yield 'event:\ndata: {}\n\n';
    }
    await expect(Array.fromAsync(_iterSseMessages(body()))).resolves.toEqual([
      { event: undefined, data: '{}' }
    ]);
  });

  it('parses mixed line endings split across chunks', async () => {
    async function* body(): AsyncGenerator<Buffer> {
      yield Buffer.from('data: {"token":"hi"}\r');
      yield Buffer.from('\n\n');
    }
    await expect(
      Array.fromAsync(TestSseStream.create({ data: body() }))
    ).resolves.toEqual([{ token: 'hi' }]);
  });

  it('discards an incomplete event at the end of a response', async () => {
    async function* body(): AsyncGenerator<string> {
      yield 'data: {"complete":true}\n\n';
      yield 'data: {"incomplete":true}\n';
    }
    await expect(
      Array.fromAsync(TestSseStream.create({ data: body() }))
    ).resolves.toEqual([{ complete: true }]);
  });

  it('accepts string, ArrayBuffer and Uint8Array chunks and skips absent chunks', async () => {
    async function* body(): AsyncGenerator<
      string | ArrayBuffer | Uint8Array | null | undefined
    > {
      yield null;
      yield 'data: {"content":"';
      yield new TextEncoder().encode('hello').buffer;
      yield;
      yield new TextEncoder().encode('"}\n\n');
    }
    await expect(
      Array.fromAsync(TestSseStream.create({ data: body() }))
    ).resolves.toEqual([{ content: 'hello' }]);
  });

  it('strips a leading BOM from a string chunk', async () => {
    async function* body(): AsyncGenerator<string> {
      yield '\uFEFFdata: {"content":"hello"}\n\n';
    }
    await expect(
      Array.fromAsync(TestSseStream.create({ data: body() }))
    ).resolves.toEqual([{ content: 'hello' }]);
  });

  it('strips at most one leading BOM from a binary stream', async () => {
    async function* body(): AsyncGenerator<Buffer> {
      yield Buffer.from([0xef, 0xbb, 0xbf, 0xef, 0xbb, 0xbf]);
      yield Buffer.from('data: {"ignored":true}\n\ndata: {"kept":true}\n\n');
    }
    await expect(
      Array.fromAsync(TestSseStream.create({ data: body() }))
    ).resolves.toEqual([{ kept: true }]);
  });
});

describe('SseStream incremental delivery', () => {
  it('ignores the DONE marker and subsequent messages without parsing them as JSON', async () => {
    async function* body(): AsyncGenerator<Buffer> {
      yield Buffer.from(
        'data: {"token":"hi"}\n\ndata: [DONE]\n\ndata: not JSON\n\n'
      );
    }
    await expect(
      Array.fromAsync(TestSseStream.create({ data: body() }))
    ).resolves.toEqual([{ token: 'hi' }]);
  });

  it('yields decoded events before requesting more response data', async () => {
    const nextChunkGate = Promise.withResolvers<boolean>();
    const nextChunkRequested = Promise.withResolvers<'read ahead'>();

    async function* createLiveBody(): AsyncGenerator<Buffer> {
      yield Buffer.from('data: {"token":"hi"}\n\n');
      nextChunkRequested.resolve('read ahead');
      await nextChunkGate.promise;
      yield Buffer.from('data: {"token":"bye"}\n\n');
    }

    const stream = TestSseStream.create<{ token: string }>({
      data: createLiveBody()
    });
    const iterator = stream[Symbol.asyncIterator]();

    try {
      await expect(
        Promise.race([iterator.next(), nextChunkRequested.promise])
      ).resolves.toEqual({
        value: { token: 'hi' },
        done: false
      });
      const second = iterator.next();
      nextChunkGate.resolve(true);
      await expect(second).resolves.toEqual({
        value: { token: 'bye' },
        done: false
      });
    } finally {
      nextChunkGate.resolve(true);
      await iterator.return?.();
    }
  });
});

describe('SseStream JSON parsing error handling', () => {
  test('includes raw payload in error when SSE data is not valid JSON', async () => {
    async function* body(): AsyncGenerator<Buffer> {
      yield Buffer.from('data: {"content": "hello"}\n');
      yield Buffer.from('\n');
      yield Buffer.from('data: Error in L\n');
      yield Buffer.from('\n');
    }

    const stream = TestSseStream.create<any>({ data: body() });

    const iter = stream[Symbol.asyncIterator]();
    await iter.next();

    const next = iter.next();
    await expect(next).rejects.toBeInstanceOf(Error);
    await expect(next).rejects.toHaveProperty(
      'cause.message',
      expect.stringContaining(
        'Server sent an unexpected non-JSON response: Error in L'
      )
    );
  });
});

function createMockSseStream<T>(items: T[]): SseStream<T> {
  const controller = new AbortController();
  async function* iterator(): AsyncGenerator<T> {
    for (const item of items) {
      yield item;
    }
  }
  return new SseStream(iterator, controller);
}

async function collectReadableStream(
  stream: ReadableStream<Uint8Array>
): Promise<string[]> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  const lines: string[] = [];

  while (true) {
    const { value, done } = await reader.read();
    if (done) {
      break;
    }
    const text = decoder.decode(value).trimEnd();
    if (text) {
      lines.push(text);
    }
  }

  return lines;
}

describe('toReadableStream', () => {
  test('produces NDJSON output from items', async () => {
    const stream = createMockSseStream([
      { foo: true },
      { bar: 'hello' },
      { baz: 42 }
    ]);

    const lines = await collectReadableStream(stream.toReadableStream());

    expect(lines).toEqual(['{"foo":true}', '{"bar":"hello"}', '{"baz":42}']);
  });

  test('handles empty stream', async () => {
    const stream = createMockSseStream([]);
    const lines = await collectReadableStream(stream.toReadableStream());
    expect(lines).toEqual([]);
  });

  test('handles single item', async () => {
    const stream = createMockSseStream([{ only: 'one' }]);
    const lines = await collectReadableStream(stream.toReadableStream());
    expect(lines).toEqual(['{"only":"one"}']);
  });

  test('aborts controller on cancel', async () => {
    const controller = new AbortController();
    let yieldCount = 0;

    async function* iterator(): AsyncGenerator<{ n: number }> {
      while (true) {
        yieldCount++;
        yield { n: yieldCount };
      }
    }

    const sseStream = new SseStream(iterator, controller);
    const readable = sseStream.toReadableStream();
    const reader = readable.getReader();

    await reader.read();
    expect(yieldCount).toBe(1);

    await reader.cancel();
    expect(controller.signal.aborted).toBe(true);
  });

  test('propagates iterator errors', async () => {
    const controller = new AbortController();
    async function* iterator(): AsyncGenerator<{ n: number }> {
      yield { n: 1 };
      throw new Error('stream failure');
    }

    const sseStream = new SseStream(iterator, controller);
    const readable = sseStream.toReadableStream();
    const reader = readable.getReader();

    const first = await reader.read();
    expect(first.done).toBe(false);

    await expect(reader.read()).rejects.toThrow('stream failure');
  });

  test('cleans up on serialization error', async () => {
    const controller = new AbortController();
    const circular: Record<string, unknown> = {};
    circular.self = circular;

    async function* iterator(): AsyncGenerator<Record<string, unknown>> {
      yield { ok: true };
      yield circular;
    }

    const sseStream = new SseStream(iterator, controller);
    const readable = sseStream.toReadableStream();
    const reader = readable.getReader();

    const first = await reader.read();
    expect(first.done).toBe(false);

    await expect(reader.read()).rejects.toThrow(
      'Converting circular structure to JSON'
    );
    expect(controller.signal.aborted).toBe(true);
  });

  test('aborts controller even if iterator.return() rejects', async () => {
    const controller = new AbortController();
    let returnCalled = false;

    const brokenIterator: AsyncIterableIterator<{ n: number }> = {
      next: async () => ({ value: { n: 1 }, done: false }),
      return: async () => {
        returnCalled = true;
        throw new Error('return failed');
      },
      [Symbol.asyncIterator]() {
        return this;
      }
    };

    const sseStream = new SseStream(() => brokenIterator, controller);
    const readable = sseStream.toReadableStream();
    const reader = readable.getReader();

    await reader.read();
    await reader.cancel();

    expect(returnCalled).toBe(true);
    expect(controller.signal.aborted).toBe(true);
  });
});
