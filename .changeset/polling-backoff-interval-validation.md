---
'@sap-ai-sdk/core': patch
---

[fix] Reject `backoff.baseIntervalMs` and `maxIntervalMs` values above Node's maximum timer delay in `waitUntilDone`, consistent with the existing `timeoutMs` check, instead of clamping them later.
