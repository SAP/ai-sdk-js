---
"@sap-ai-sdk/ai-api": minor
---

[feat] Add model discovery and deployment resolution helpers.
Introduce `listModels()` function to list available Gen AI Hub models, with composable helpers `filterFoundationModelsNonDeprecated()` and `getFoundationModelLatestVersions()` functions to filter deprecated versions and select the latest versions.
Expose `getFoundationModelDeploymentId()`, `getFoundationModelDeploymentUrl()`, `getOrchestrationDeploymentId()`, and `getOrchestrationDeploymentUrl()` functions in the public API.
