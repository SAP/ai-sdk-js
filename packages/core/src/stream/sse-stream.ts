import { ErrorWithCause, pickValueIgnoreCase } from '@sap-cloud-sdk/util';

import { createParser } from 'eventsource-parser';

import type { HttpResponse } from '@sap-cloud-sdk/http-client';

import type { ServerSentEvent } from './sse-decoder.ts';

type SseMessage = Pick<ServerSentEvent, 'event' | 'data'>;

/**
 * Stream implemented as an async iterable.
 */
export class SseStream<Item> implements AsyncIterable<Item> {
  protected static transformToSseStream<Item>(
    response: HttpResponse,
    controller: AbortController
  ): SseStream<Item> {
    let consumed = false;

    async function* iterator(): AsyncIterator<Item, any, undefined> {
      if (consumed) {
        throw new Error('Cannot iterate over a consumed stream.');
      }
      consumed = true;
      let done = false;

      try {
        const contentType = pickValueIgnoreCase(
          response.headers,
          'content-type'
        );
        if (
          typeof contentType === 'string' &&
          contentType.split(';', 1)[0].trim().toLowerCase() !==
            'text/event-stream'
        ) {
          throw new Error('Expected a text/event-stream response.');
        }
        for await (const sse of _iterSseMessages(response, controller)) {
          if (done) {
            continue;
          }

          if (sse.data.startsWith('[DONE]')) {
            done = true;
            continue;
          }

          let data: any;

          try {
            data = JSON.parse(sse.data);
          } catch (e: any) {
            throw new ErrorWithCause(
              `Server sent an unexpected non-JSON response: ${sse.data.length > 256 ? sse.data.slice(0, 256) + '...' : sse.data}`,
              e
            );
          }

          if (data?.error) {
            throw new Error(
              `Error received from the server.\n${JSON.stringify(data.error)}`
            );
          }

          // Yield also the event if it exists, otherwise just the data
          yield sse.event === null ? data : ({ event: sse.event, data } as any);
        }
        done = true;
      } catch (e: any) {
        // Ignore the error if controller was aborted
        if (e instanceof Error && e.name === 'CanceledError') {
          return;
        }
        throw new ErrorWithCause('Error while iterating over SSE stream.', e);
      } finally {
        // Make sure that the controller is aborted if the stream was not fully consumed
        if (!done) {
          controller.abort();
        }
      }
    }

    return new SseStream(iterator, controller);
  }

  public iterator: () => AsyncIterator<Item>;
  controller: AbortController;

  constructor(
    iterator: () => AsyncIterator<Item>,
    controller: AbortController
  ) {
    this.iterator = iterator;
    this.controller = controller;
  }

  [Symbol.asyncIterator](): AsyncIterator<Item> {
    return this.iterator();
  }

  /**
   * Converts this stream to a newline-delimited JSON ReadableStream.
   * @returns A ReadableStream of UTF-8 encoded NDJSON bytes.
   */
  toReadableStream(): ReadableStream<Uint8Array> {
    let iter: AsyncIterator<Item>;
    const encoder = new TextEncoder();
    const { controller: abortController } = this;
    const getIterator = () => this[Symbol.asyncIterator]();

    async function cleanup() {
      try {
        await iter.return?.();
      } catch {
        // Best-effort: ignore errors during iterator teardown.
      } finally {
        abortController.abort();
      }
    }

    return new ReadableStream<Uint8Array>({
      async start() {
        iter = getIterator();
      },
      async pull(controller) {
        try {
          const { value, done } = await iter.next();
          if (done) {
            controller.close();
            return;
          }
          controller.enqueue(encoder.encode(JSON.stringify(value) + '\n'));
        } catch (err) {
          await cleanup();
          controller.error(err);
        }
      },
      async cancel() {
        await cleanup();
      }
    });
  }
}

/**
 * @internal
 */
export async function* _iterSseMessages(
  response: HttpResponse,
  controller: AbortController
): AsyncGenerator<SseMessage, void, unknown> {
  if (!response.data) {
    controller.abort();
    throw new Error('Attempted to iterate over a response with no body');
  }

  const decoder = new TextDecoder();
  let encoder: InstanceType<typeof TextEncoder> | undefined;
  const events: SseMessage[] = [];
  const parser = createParser({
    onEvent: message => {
      events.push({ event: message.event || null, data: message.data });
    }
  });

  for await (const chunk of response.data) {
    if (chunk == null) {
      continue;
    }

    const bytes =
      typeof chunk === 'string'
        ? (encoder ??= new TextEncoder()).encode(chunk)
        : chunk instanceof ArrayBuffer
          ? new Uint8Array(chunk)
          : chunk;
    parser.feed(decoder.decode(bytes, { stream: true }));
    yield* events;
    events.length = 0;
  }

  parser.feed(decoder.decode());
  yield* events;
}
