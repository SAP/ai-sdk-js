import { isErrorWithCause, pickValueIgnoreCase } from '@sap-cloud-sdk/util';

import { executeLocationRequest } from '../http-client.ts';
import { PollFailedError } from './poll-failed-error.ts';
import { PollTimeoutError } from './poll-timeout-error.ts';
import {
  httpStatus,
  nextIntervalMs,
  pollRetryMiddleware,
  sleep,
  validateBackoff,
  validateMaxConsecutiveErrors,
  validateTimeoutMs
} from './retry.ts';

import type { HttpDestinationOrFetchOptions } from '@sap-cloud-sdk/connectivity';
import type {
  CustomRequestConfig,
  HttpResponse
} from '@sap-cloud-sdk/http-client';

import type { OpenApiRequestBuilder } from '../openapi-request-builder.ts';
import type { Backoff } from './retry.ts';

export { PollFailedError, PollTimeoutError };
export type { Backoff } from './retry.ts';

const DEFAULT_TIMEOUT_MS = 60 * 60 * 1_000;

// A unique sentinel (never equal to a resource of type T) marking that a `notFound: 'resolve'`
// status read observed a 404 — i.e. the resource is gone.
const GONE = Symbol('gone');

/**
 * Terminal evaluation of a polled resource: still pending, successfully done, or a terminal
 * failure carrying a human-readable reason.
 */
export type PollStatus = 'pending' | 'done' | { failed: string };

// Validates a checkStatus return against the PollStatus contract. A JS caller (the type system
// bypassed) that returns anything else — undefined, a bare string like 'COMPLETED', or an object
// without a string `failed` — has a mapping bug; reject it with a RangeError so it surfaces at once
// instead of being read as pending and polling until the timeout budget is spent (the same silent-
// poll hole resolveCheckStatus guards against for a missing checkStatus).
function assertPollStatus(status: PollStatus): void {
  if (
    status === 'pending' ||
    status === 'done' ||
    (status !== null &&
      typeof status === 'object' &&
      typeof status.failed === 'string')
  ) {
    return;
  }
  const seen = typeof status === 'string' ? status : typeof status;
  throw new RangeError(
    `checkStatus must return 'pending', 'done', or { failed: string }, got ${seen}.`
  );
}

// Narrows a validated PollStatus to the terminal-failure arm. The `!== null` guard is load-bearing:
// `typeof null === 'object'`, so without it a null (rejected upstream by assertPollStatus) would
// still narrow here. The object arm is the only non-string PollStatus variant.
function isFailure(status: PollStatus): status is { failed: string } {
  return status !== null && typeof status === 'object';
}

/** Fields shared by every polling call, independent of the `notFound` mode. */
interface PollOptionsBase<T> {
  /**
   * The request that reads the status, re-executed on each poll. Pass an
   * {@link OpenApiRequestBuilder} directly when the status id is known, or a factory that derives
   * it from the trigger's `202` response. Omit it to poll the `202` `Location` header
   * automatically — the response is then typed only by the caller's explicit `<T>`. The automatic
   * read inherits the trigger's `AI-Resource-Group`; a group you set on `requestConfig.headers`
   * overrides it, and only when neither is present does it fall back to `'default'` (a wrong group
   * would 404 and, under `notFound: 'resolve'`, read as "gone").
   */
  statusRequest?:
    | OpenApiRequestBuilder<T>
    | ((created: HttpResponse) => OpenApiRequestBuilder<T>);
  /** The destination to execute the requests against. */
  destination?: HttpDestinationOrFetchOptions;
  /** Custom request configuration forwarded to the trigger and the status requests. */
  requestConfig?: CustomRequestConfig;
  /** Signal that cancels polling and any in-flight request (composed with the timeout). */
  signal?: AbortSignal;
}

/**
 * Polling options for the default (`notFound: 'throw'`) mode. `checkStatus` is required — there
 * is no implicit completion, so a create/update flow cannot silently poll until timeout.
 */
interface PollOptionsThrow<T> extends PollOptionsBase<T> {
  notFound?: 'throw';
  /**
   * Evaluates the polled resource: `'pending'` to keep polling, `'done'` on success, or
   * `{ failed: reason }` to stop with a {@link PollFailedError}.
   */
  checkStatus: (resource: T) => PollStatus;
}

/**
 * Polling options for delete-style flows (`notFound: 'resolve'`). A `404` completes with
 * `undefined`, so `checkStatus` is optional and defaults to `() => 'pending'` (the `404` is the
 * only terminal state).
 */
interface PollOptionsResolve<T> extends PollOptionsBase<T> {
  notFound: 'resolve';
  checkStatus?: (resource: T) => PollStatus;
}

/**
 * Options shared by {@link poll} and {@link waitUntilDone}.
 * @template T - The status resource type.
 */
export type PollOptions<T> = PollOptionsThrow<T> | PollOptionsResolve<T>;

/** Extra options for {@link waitUntilDone} on top of {@link PollOptions}. */
interface WaitExtras<T> {
  /** Wall-clock budget in milliseconds before a {@link PollTimeoutError} is thrown. Defaults to one hour. */
  timeoutMs?: number;
  /** Backoff strategy for the wait between polls. Defaults to exponential + jitter over a 60s base. */
  backoff?: Backoff;
  /** Maximum number of consecutive retryable request errors tolerated before the last error is propagated. Defaults to 5. */
  maxConsecutiveErrors?: number;
  /**
   * Called after each poll that read a resource — including a terminal failure state, just before
   * {@link PollStatus} is evaluated (so a progress callback observes every state the engine sees).
   */
  onPoll?: (resource: T) => void;
}

/**
 * Options for {@link waitUntilDone}.
 * @template T - The status resource type.
 */
export type WaitOptions<T> = PollOptions<T> & WaitExtras<T>;

// Composes the caller's requestConfig.signal with the engine's control signal so both can
// cancel, rather than overwriting the caller's signal.
function composeRequestConfig(
  requestConfig: CustomRequestConfig | undefined,
  controlSignal: AbortSignal
): CustomRequestConfig {
  const callerSignal = requestConfig?.signal;
  const signal = callerSignal
    ? AbortSignal.any([callerSignal, controlSignal])
    : controlSignal;
  return { ...requestConfig, signal };
}

// Resolves the completion predicate: the caller's checkStatus, or the delete-flow default
// (() => 'pending') when notFound: 'resolve'. Without either, a create/update flow would poll
// silently until timeout, so that combination is rejected (mirrors the type-level requirement
// for JS callers that bypass it).
function resolveCheckStatus<T>(
  options: PollOptions<T>
): (resource: T) => PollStatus {
  if (options.checkStatus) {
    return options.checkStatus;
  }
  if (options.notFound === 'resolve') {
    return () => 'pending';
  }
  throw new RangeError("checkStatus is required unless notFound is 'resolve'.");
}

// Resolves the status request once (builder, factory, or the automatic Location path when
// statusRequest is omitted), then re-executes it per poll, mapping a resolved 404 to GONE.
function createStatusReader<T>(
  created: HttpResponse,
  options: PollOptions<T>
): (signal: AbortSignal) => Promise<T | typeof GONE> {
  const { statusRequest, notFound, destination, requestConfig } = options;
  let read: (signal: AbortSignal) => Promise<T>;
  if (statusRequest === undefined) {
    read = async signal => {
      const location = created.headers?.location;
      if (typeof location !== 'string') {
        throw new Error(
          'Creation response did not include a Location header to poll; pass statusRequest explicitly.'
        );
      }
      const response = await executeLocationRequest(
        location,
        composeRequestConfig(requestConfig, signal),
        destination
      );
      return response.data as T;
    };
  } else {
    // Resolve the builder once (not per poll), then re-execute it each poll.
    const builder =
      typeof statusRequest === 'function'
        ? statusRequest(created)
        : statusRequest;
    read = signal =>
      builder.execute(destination, composeRequestConfig(requestConfig, signal));
  }
  return async signal => {
    try {
      return await read(signal);
    } catch (error) {
      if (notFound === 'resolve' && httpStatus(error) === 404) {
        return GONE;
      }
      throw error;
    }
  };
}

// True when the error is an abort/timeout cancellation: the `AbortError`/`TimeoutError` shapes that
// node:timers/promises and AbortSignal raise, or an `ErrorWithCause` that either carries the message
// 'Request aborted.' (executeRequest's wrapper for a cancelled in-flight request) or whose rootCause
// is an `AbortError`/`TimeoutError`/axios `CanceledError`. A thrown checkStatus/onPoll bug or a
// non-HTTP request failure that merely coincided with the deadline is none of these and keeps its
// own identity.
function isAbortLikeError(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false;
  }
  if (error.name === 'AbortError' || error.name === 'TimeoutError') {
    return true;
  }
  if (isErrorWithCause(error)) {
    if (error.message === 'Request aborted.') {
      return true;
    }
    const root = error.rootCause;
    return (
      root instanceof Error &&
      (root.name === 'AbortError' ||
        root.name === 'TimeoutError' ||
        root.name === 'CanceledError')
    );
  }
  return false;
}

// For the automatic Location path (no statusRequest), the status read has no builder to carry the
// trigger's AI-Resource-Group. Inherit it from the trigger so callers don't duplicate the header;
// a group the caller already put on requestConfig.headers wins.
async function inheritResourceGroup<T>(
  trigger: OpenApiRequestBuilder<unknown>,
  options: PollOptions<T>
): Promise<CustomRequestConfig | undefined> {
  const { statusRequest, requestConfig } = options;
  if (
    statusRequest !== undefined ||
    pickValueIgnoreCase(requestConfig?.headers, 'ai-resource-group') !==
      undefined
  ) {
    return requestConfig;
  }
  const resourceGroup = await trigger.resourceGroup();
  if (resourceGroup === undefined) {
    return requestConfig;
  }
  return {
    ...requestConfig,
    headers: { 'ai-resource-group': resourceGroup, ...requestConfig?.headers }
  };
}

/**
 * Polls an asynchronous operation as a pure state machine, without waiting between polls.
 *
 * The first `next()` runs the `trigger` request and performs the first status read; each
 * subsequent `next()` performs one more. Pending states are yielded, a terminal failure throws a
 * {@link PollFailedError}, and the terminal resource is returned when `checkStatus` reports
 * `'done'` (or `undefined` when a `404` completes a `notFound: 'resolve'` flow).
 *
 * This generator never sleeps and does not retry transient request errors — the caller drives the
 * cadence and error handling. Use {@link waitUntilDone} for the batteries-included case.
 * @template T - The status resource type.
 * @param trigger - The request builder for the asynchronous operation (returns `202`).
 * @param options - Polling configuration.
 * @returns An async generator yielding each pending resource and returning the terminal resource.
 * @yields The resource observed on each pending poll.
 * @throws PollFailedError on a terminal failure state.
 * @throws RangeError when checkStatus is omitted and notFound is not 'resolve'.
 */
export async function* poll<T>(
  trigger: OpenApiRequestBuilder<unknown>,
  options: PollOptions<T>
): AsyncGenerator<T, T | undefined, void> {
  const checkStatus = resolveCheckStatus(options);
  const { destination, signal } = options;
  const requestConfig = await inheritResourceGroup(trigger, options);
  signal?.throwIfAborted();
  const controller = new AbortController();
  const control = signal
    ? AbortSignal.any([signal, controller.signal])
    : controller.signal;
  const created = await trigger.executeRaw(
    destination,
    composeRequestConfig(requestConfig, control)
  );
  const read = createStatusReader(created, { ...options, requestConfig });

  try {
    for (;;) {
      control.throwIfAborted();
      const resource = await read(control);
      if (resource === GONE) {
        return undefined;
      }
      const status = checkStatus(resource);
      assertPollStatus(status);
      if (isFailure(status)) {
        throw new PollFailedError(status.failed, resource);
      }
      if (status === 'done') {
        return resource;
      }
      yield resource;
    }
  } finally {
    controller.abort();
  }
}

/**
 * Runs an asynchronous operation and waits until it reaches a terminal state.
 *
 * Executes the `trigger` request once, then polls `statusRequest` (or the `202` `Location` header
 * when it is omitted) with exponential backoff and jitter, honoring a `Retry-After` header on
 * transient errors. Returns the terminal resource; throws a {@link PollFailedError} on a terminal
 * failure and a {@link PollTimeoutError} when the `timeoutMs` budget is exhausted. With
 * `notFound: 'resolve'` the result is `undefined` once the resource is gone.
 * @template T - The status resource type.
 * @param trigger - The request builder for the asynchronous operation (returns `202`).
 * @param options - Polling and request configuration.
 * @returns The terminal resource.
 * @throws PollFailedError on a terminal failure state.
 * @throws PollTimeoutError when the wall-clock budget is exhausted.
 * @throws RangeError when checkStatus is omitted without notFound 'resolve', or when timeoutMs, maxConsecutiveErrors, or backoff fail validation.
 */
export function waitUntilDone<T>(
  trigger: OpenApiRequestBuilder<unknown>,
  options: PollOptionsThrow<T> & WaitExtras<T>
): Promise<T>;
export function waitUntilDone<T>(
  trigger: OpenApiRequestBuilder<unknown>,
  options: WaitOptions<T>
): Promise<T | undefined>;
export async function waitUntilDone<T>(
  trigger: OpenApiRequestBuilder<unknown>,
  options: WaitOptions<T>
): Promise<T | undefined> {
  const checkStatus = resolveCheckStatus(options);
  const {
    timeoutMs = DEFAULT_TIMEOUT_MS,
    backoff,
    maxConsecutiveErrors,
    onPoll,
    destination,
    signal: optionSignal
  } = options;
  const requestSignal = options.requestConfig?.signal;
  const signal = requestSignal
    ? AbortSignal.any([requestSignal, ...(optionSignal ? [optionSignal] : [])])
    : optionSignal;

  validateTimeoutMs(timeoutMs);
  validateMaxConsecutiveErrors(maxConsecutiveErrors);
  validateBackoff(backoff);

  const requestConfig = await inheritResourceGroup(trigger, options);
  const started = Date.now();
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  const control = signal
    ? AbortSignal.any([signal, timeoutSignal])
    : timeoutSignal;

  // AbortSignal.timeout surfaces budget exhaustion as a TimeoutError abort; translate only that
  // into a domain PollTimeoutError. A caller abort, a thrown checkStatus/onPoll bug, or a non-HTTP
  // request failure that merely coincided with the deadline keeps its own identity.
  const toPollError = (error: unknown): unknown =>
    timeoutSignal.aborted && !signal?.aborted && isAbortLikeError(error)
      ? new PollTimeoutError(Date.now() - started)
      : error;

  try {
    control.throwIfAborted();
    const created = await trigger.executeRaw(
      destination,
      composeRequestConfig(requestConfig, control)
    );

    // Retry transient status-read failures with a custom middleware instead of a hand-rolled
    // loop. Injected only here, so the pure `poll` generator stays retry-free (the caller owns its
    // retries); the trigger above runs once, unretried.
    const readConfig: CustomRequestConfig = {
      ...requestConfig,
      middleware: [
        ...(requestConfig?.middleware ?? []),
        pollRetryMiddleware({ backoff, maxConsecutiveErrors, signal: control })
      ]
    };
    const read = createStatusReader(created, {
      ...options,
      requestConfig: readConfig
    });

    let pollCount = 0;
    for (;;) {
      control.throwIfAborted();
      const resource = await read(control);
      if (resource === GONE) {
        return undefined;
      }
      onPoll?.(resource);
      const status = checkStatus(resource);
      assertPollStatus(status);
      if (isFailure(status)) {
        throw new PollFailedError(status.failed, resource);
      }
      if (status === 'done') {
        return resource;
      }
      pollCount += 1;
      await sleep(nextIntervalMs(backoff, pollCount), control);
    }
  } catch (error) {
    throw toPollError(error);
  }
}
