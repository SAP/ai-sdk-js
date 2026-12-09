import {
  poll,
  PollFailedError,
  PollTimeoutError,
  waitUntilDone
} from '@sap-ai-sdk/core';

import { expectAssignable, expectError, expectType } from 'tsd';

import type { OpenApiRequestBuilder, PollStatus } from '@sap-ai-sdk/core';
import type { HttpResponse } from '@sap-cloud-sdk/http-client';

interface Created {
  collectionURL: string;
}
interface Pending {
  monitorURL: string;
}
type Status = Created | Pending;

declare const trigger: OpenApiRequestBuilder<unknown>;
declare const statusRequest: OpenApiRequestBuilder<Status>;
const checkStatus = (s: Status): PollStatus =>
  'collectionURL' in s ? 'done' : 'pending';

// waitUntilDone resolves to the status type; T is inferred from statusRequest.
expectType<Promise<Status>>(
  waitUntilDone(trigger, { statusRequest, checkStatus })
);

// A factory form derives the status request from the trigger's 202 response.
expectType<Promise<Status>>(
  waitUntilDone(trigger, {
    statusRequest: (created: HttpResponse) => {
      expectType<HttpResponse>(created);
      return statusRequest;
    },
    checkStatus
  })
);

// notFound: 'resolve' widens the result to include undefined.
expectType<Promise<Status | undefined>>(
  waitUntilDone(trigger, { statusRequest, checkStatus, notFound: 'resolve' })
);

// Sound for a typed variable too (not just an inline literal): a 'throw' | 'resolve'
// variable must resolve to Promise<Status | undefined>, never silently to Promise<Status>.
declare const nf: 'throw' | 'resolve';
expectType<Promise<Status | undefined>>(
  waitUntilDone(trigger, { statusRequest, checkStatus, notFound: nf })
);

// poll yields the status type and returns the status type (or undefined).
expectType<AsyncGenerator<Status, Status | undefined, void>>(
  poll(trigger, { statusRequest, checkStatus })
);

// poll with statusRequest omitted infers T from checkStatus.
expectType<AsyncGenerator<Status, Status | undefined, void>>(
  poll(trigger, { checkStatus })
);

// poll requires checkStatus unless notFound: 'resolve'.
expectError(poll(trigger, {}));

// statusRequest omitted → the engine polls the 202 Location automatically; T still comes from
// checkStatus (or an explicit <T>).
expectType<Promise<Status>>(waitUntilDone(trigger, { checkStatus }));

// checkStatus is optional when notFound: 'resolve' (defaults to () => 'pending').
expectType<Promise<Status | undefined>>(
  waitUntilDone<Status>(trigger, { notFound: 'resolve' })
);

// checkStatus is required unless notFound: 'resolve' — the create/update no-op footgun stays a
// compile error.
expectError(waitUntilDone<Status>(trigger, {}));

// Error types.
const timeout = new PollTimeoutError(1000);
expectAssignable<Error>(timeout);
expectType<number>(timeout.elapsedMs);

const failed = new PollFailedError('reason', { status: 'ERROR' });
expectAssignable<Error>(failed);
expectType<unknown>(failed.resource);
