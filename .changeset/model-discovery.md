---
"@sap-ai-sdk/ai-api": minor
---

[feat] Add model discovery and deployment resolution helpers.
Add `listModels()` to list available Gen AI Hub models.
Add `filterFoundationModelsNonDeprecated()` to remove deprecated model versions, and `getFoundationModelLatestVersions()` to get the latest version per model.
Expose `getFoundationModelDeploymentId()`, `getFoundationModelDeploymentUrl()`, `getOrchestrationDeploymentId()`, and `getOrchestrationDeploymentUrl()` in the public API.
