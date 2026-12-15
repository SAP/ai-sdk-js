---
'@sap-ai-sdk/core': patch
---

[fix] Forward headers and params in OpenApiRequestBuilder.addCustomRequestConfiguration() and merge them case-insensitively with builder and execute() options instead of dropping them.
