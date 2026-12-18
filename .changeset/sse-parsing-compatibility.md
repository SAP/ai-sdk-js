---
'@sap-ai-sdk/core': patch
---

[compat] Event-only blocks and incomplete events at the end of a response no longer produce stream messages.
Unknown SSE fields are now ignored per the SSE specification instead of throwing, and responses with a missing or non-`text/event-stream` `Content-Type` header are rejected before reading the body.
