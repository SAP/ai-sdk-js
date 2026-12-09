---
'@sap-ai-sdk/ai-api': patch
---

[fix] Re-export `resolveDeploymentUrl()`, which was unintentionally removed from the public API in v2.19.0, and deprecate it.
Use `getFoundationModelDeploymentUrl()` or `getOrchestrationDeploymentUrl()` instead.
