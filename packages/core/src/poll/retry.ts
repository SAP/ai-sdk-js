import { setTimeout as delay } from 'node:timers/promises';

import { isErrorWithCause } from '@sap-cloud-sdk/util';

import type { HttpMiddleware } from '@sap-cloud-sdk/http-client';

const DEFAULT_BASE_INTERVAL_MS = 60_000;
const DEFAULT_FACTOR = 2;
const DEFAULT_MAX_CONSECUTIVE_ERRORS = 5;
// Ignore a Retry-After larger than this (e.g. a bogus far-future HTTP-date); fall back to backoff.
const MAX_RETRY_AFTER_MS = 24 * 60 * 60 * 1_000;
// Node's maximum setTimeout delay; a larger value silently clamps to 1ms (fires near-immediately).
const TIMEOUT_MAX_MS = 2_147_483_647;

/**
 * Exponential backoff configuration for the wait between polls. The wait before poll `n` is
 * `min(baseIntervalMs * factor ** (n - 1) [× jitter], maxIntervalMs)`, where jitter is a
 * random factor in `[1, 2)` applied when `randomize` is set. Defaults mirror
 * `async-retry`/`node-retry` (factor 2, jitter on).
 */
export interface Backoff {
  /** Base wait before the first retry, in milliseconds. Defaults to 60,000. */
  baseIntervalMs?: number;
  /** Exponential multiplier applied per poll. Defaults to 2. */
  factor?: number;
  /** Upper bound for a single wait, in milliseconds (applied after jitter). Defaults to unbounded. */
  maxIntervalMs?: number;
  /** Add random jitter (×[1, 2)) to each wait to avoid a thundering herd. Defaults to true. */
  randomize?: boolean;
}

/**
 * Computes the backoff wait for a 1-based attempt; the max bound is applied after jitter, and the
 * result is capped at Node's maximum timer delay so a large interval cannot silently fire early.
 * @param backoff - The backoff configuration, or undefined for defaults.
 * @param attempt - The 1-based attempt number.
 * @returns The wait in milliseconds.
 * @internal
 */
export function nextIntervalMs(
  backoff: Backoff | undefined,
  attempt: number
): number {
  const base = backoff?.baseIntervalMs ?? DEFAULT_BASE_INTERVAL_MS;
  const factor = backoff?.factor ?? DEFAULT_FACTOR;
  const randomize = backoff?.randomize ?? true;
  const raw = base * factor ** Math.max(attempt - 1, 0);
  const jittered = randomize ? raw * (1 + Math.random()) : raw;
  return Math.min(jittered, backoff?.maxIntervalMs ?? jittered, TIMEOUT_MAX_MS);
}

/**
 * Sleeps for `ms`, rejecting if the signal aborts.
 * @param ms - The duration in milliseconds (clamped to >= 0).
 * @param signal - A signal that rejects the sleep when aborted.
 * @internal
 */
export async function sleep(ms: number, signal: AbortSignal): Promise<void> {
  await delay(Math.max(ms, 0), undefined, { signal });
}

/**
 * Rejects clearly-invalid backoff numbers: a zero/negative/NaN/non-finite interval, a `factor`
 * below 1, or a `maxIntervalMs` below `baseIntervalMs`. (A small-but-positive `baseIntervalMs` is
 * allowed, so an aggressive cadence is still the caller's choice.) The interval bounds are
 * millisecond timer delays, so they are validated by {@link validateTimeoutMs} (same positive,
 * finite, within-timer-maximum constraint); only `factor` and the `max >= base` ordering are
 * checked here.
 * @param backoff - The backoff configuration to validate.
 * @throws RangeError when an interval is not a positive finite number within the timer maximum,
 * `factor` is below 1, or `maxIntervalMs` is below `baseIntervalMs`.
 * @internal
 */
export function validateBackoff(backoff: Backoff | undefined): void {
  if (!backoff) {
    return;
  }
  const { baseIntervalMs, factor, maxIntervalMs } = backoff;
  if (baseIntervalMs !== undefined) {
    validateTimeoutMs(baseIntervalMs, 'backoff.baseIntervalMs');
  }
  if (factor !== undefined && (!Number.isFinite(factor) || factor < 1)) {
    throw new RangeError(
      `backoff.factor must be a finite number >= 1, got ${factor}.`
    );
  }
  if (maxIntervalMs !== undefined) {
    validateTimeoutMs(maxIntervalMs, 'backoff.maxIntervalMs');
  }
  if (
    baseIntervalMs !== undefined &&
    maxIntervalMs !== undefined &&
    maxIntervalMs < baseIntervalMs
  ) {
    throw new RangeError(
      `backoff.maxIntervalMs (${maxIntervalMs}) must be >= backoff.baseIntervalMs (${baseIntervalMs}).`
    );
  }
}

/**
 * Validates a millisecond timer delay: a positive, finite number no larger than Node's maximum
 * timer delay (a larger value makes the underlying timer fire almost immediately). Used for
 * `timeoutMs` and, via {@link validateBackoff}, for the backoff interval bounds.
 * @param value - The delay in milliseconds to validate.
 * @param name - The option name used in the error message. Defaults to `'timeoutMs'`.
 * @throws RangeError when the value is not positive/finite or exceeds the timer maximum.
 * @internal
 */
export function validateTimeoutMs(value: number, name = 'timeoutMs'): void {
  if (!Number.isFinite(value) || value <= 0) {
    throw new RangeError(
      `${name} must be a positive, finite number, got ${value}.`
    );
  }
  if (value > TIMEOUT_MAX_MS) {
    throw new RangeError(
      `${name} must not exceed ${TIMEOUT_MAX_MS} (Node's maximum timer delay), got ${value}.`
    );
  }
}

/**
 * Validates the consecutive-error ceiling: a positive integer, or undefined for the default.
 * @param maxConsecutiveErrors - The ceiling to validate.
 * @throws RangeError when the value is defined but not a positive integer.
 * @internal
 */
export function validateMaxConsecutiveErrors(
  maxConsecutiveErrors: number | undefined
): void {
  if (
    maxConsecutiveErrors !== undefined &&
    (!Number.isInteger(maxConsecutiveErrors) || maxConsecutiveErrors < 1)
  ) {
    throw new RangeError(
      `maxConsecutiveErrors must be a positive integer, got ${maxConsecutiveErrors}.`
    );
  }
}

// The AI Core http-client wraps failures in ErrorWithCause; rootCause is the underlying axios
// error, which carries the HTTP response (status/headers) and the network error code. Inside a
// retry middleware the error is the raw axios error instead, so unwrap only when wrapped.
interface HttpErrorShape {
  response?: { status?: number; headers?: Record<string, unknown> };
  code?: string;
}

function rootCauseOf(error: unknown): HttpErrorShape | undefined {
  const root =
    error instanceof Error && isErrorWithCause(error) ? error.rootCause : error;
  return root !== null && typeof root === 'object' ? root : undefined;
}

/**
 * Extracts the HTTP status from a thrown error, unwrapping `ErrorWithCause` when present.
 * @param error - The thrown error (a raw axios error or an `ErrorWithCause`).
 * @returns The HTTP status code, or undefined when none is present.
 * @internal
 */
export function httpStatus(error: unknown): number | undefined {
  const status = rootCauseOf(error)?.response?.status;
  return typeof status === 'number' ? status : undefined;
}

function errorCode(error: unknown): string | undefined {
  const code = rootCauseOf(error)?.code;
  return typeof code === 'string' ? code : undefined;
}

// Reads a `Retry-After` header (delta-seconds or HTTP-date) from a thrown error, in ms.
// Non-positive or absurd values are ignored so the backoff takes over instead.
function retryAfterMs(error: unknown): number | undefined {
  const raw = rootCauseOf(error)?.response?.headers?.['retry-after'];
  if (typeof raw !== 'string' && typeof raw !== 'number') {
    return undefined;
  }
  // A blank header (`Number('') === 0`) must not read as "retry immediately" — fall back to backoff.
  if (typeof raw === 'string' && raw.trim() === '') {
    return undefined;
  }
  const seconds = Number(raw);
  const ms = Number.isFinite(seconds)
    ? Math.max(seconds, 0) * 1_000
    : httpDateToDelayMs(Date.parse(String(raw)));
  // A non-positive delay (negative delta-seconds, or an HTTP-date already in the past) must not
  // trigger a zero-wait busy retry — fall back to backoff.
  if (ms === undefined || ms <= 0 || ms > MAX_RETRY_AFTER_MS) {
    return undefined;
  }
  return ms;
}

// Converts an absolute HTTP-date (epoch ms) to a delay from now in ms; undefined if unparseable.
function httpDateToDelayMs(dateMs: number): number | undefined {
  return Number.isNaN(dateMs) ? undefined : Math.max(dateMs - Date.now(), 0);
}

function classifyError(error: unknown): 'retryable' | 'fatal' {
  const status = httpStatus(error);
  if (status === 429 || status === 502 || status === 503 || status === 504) {
    return 'retryable';
  }
  const code = errorCode(error);
  if (code === 'ECONNRESET' || code === 'ETIMEDOUT' || code === 'EAI_AGAIN') {
    return 'retryable';
  }
  return 'fatal';
}

/**
 * Options for {@link pollRetryMiddleware}.
 * @internal
 */
export interface RetryMiddlewareOptions {
  /** Backoff strategy used when the error carries no `Retry-After` hint. */
  backoff?: Backoff;
  /** Maximum consecutive retryable failures tolerated before the last error is propagated. Defaults to 5. */
  maxConsecutiveErrors?: number;
  /** Signal that cancels an in-flight wait between retries. */
  signal: AbortSignal;
}

/**
 * Builds an {@link HttpMiddleware} that retries transient request failures (status
 * `429/502/503/504` and the `ECONNRESET`/`ETIMEDOUT`/`EAI_AGAIN` network codes), honoring a
 * `Retry-After` header and otherwise backing off exponentially. A non-transient error, or one
 * past the consecutive-error ceiling, is rethrown unchanged.
 *
 * The stock `@sap-cloud-sdk/resilience` `retry()` cannot cover this case — it bails on every
 * `4xx` (so never retries `429`), ignores `Retry-After`, and has no configurable backoff.
 * @param options - Retry configuration.
 * @returns A middleware to inject via `requestConfig.middleware`.
 * @internal
 */
export function pollRetryMiddleware(
  options: RetryMiddlewareOptions
): HttpMiddleware {
  const {
    backoff,
    maxConsecutiveErrors = DEFAULT_MAX_CONSECUTIVE_ERRORS,
    signal
  } = options;
  return ({ fn }) =>
    async arg => {
      let consecutiveErrors = 0;
      for (;;) {
        signal.throwIfAborted();
        try {
          return await fn(arg);
        } catch (error) {
          if (classifyError(error) === 'fatal') {
            throw error;
          }
          consecutiveErrors += 1;
          if (consecutiveErrors > maxConsecutiveErrors) {
            throw error;
          }
          const hint = retryAfterMs(error);
          await sleep(
            hint ?? nextIntervalMs(backoff, consecutiveErrors),
            signal
          );
        }
      }
    };
}
