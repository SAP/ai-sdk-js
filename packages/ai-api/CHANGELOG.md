# @sap-ai-sdk/ai-api

## 2.19.2

### Patch Changes

- [fix] Re-export `resolveDeploymentUrl()`, which was unintentionally removed from the public API in v2.19.0, and deprecate it.
  Use `getFoundationModelDeploymentUrl()` or `getOrchestrationDeploymentUrl()` instead.

## 2.19.1

## 2.19.0

### Minor Changes

- [feat] Add model discovery and deployment resolution helpers.
  Add `listModels()` to list available Gen AI Hub models.
  Add `filterFoundationModelsNonDeprecated()` to remove deprecated model versions, and `getFoundationModelLatestVersions()` to get the latest version per model.
  Expose `getFoundationModelDeploymentId()`, `getFoundationModelDeploymentUrl()`, `getOrchestrationDeploymentId()`, and `getOrchestrationDeploymentUrl()` in the public API.

## 2.18.0

### Patch Changes

- [fix] Exclude destinations from deployment resolution errors to avoid exposing credentials.

## 2.17.0

## 2.16.0

### Patch Changes

- Updated dependencies [0da56e2]
- Updated dependencies [3483acb]
- Updated dependencies [94b36e5]
- Updated dependencies [4b2c014]
  - @sap-ai-sdk/core@2.16.0

## 2.15.0

### Patch Changes

- Updated dependencies [a5407c8]
  - @sap-ai-sdk/core@2.15.0

## 2.14.0

### Patch Changes

- Updated dependencies [cca7edd]
- Updated dependencies [cca7edd]
  - @sap-ai-sdk/core@2.14.0

## 2.13.0

### Patch Changes

- Updated dependencies [11baf52]
- Updated dependencies [cb8ffe7]
- Updated dependencies [a8c9b29]
- Updated dependencies [6542a2a]
  - @sap-ai-sdk/core@2.13.0

## 2.12.0

### Patch Changes

- Updated dependencies [0f10482]
- Updated dependencies [e944aa1]
- Updated dependencies [2faf4a8]
  - @sap-ai-sdk/core@2.12.0

## 2.11.0

### Patch Changes

- Updated dependencies [c8c0e41]
- Updated dependencies [75bb9a9]
  - @sap-ai-sdk/core@2.11.0

## 2.10.0

### Patch Changes

- Updated dependencies [8cb466a]
  - @sap-ai-sdk/core@2.10.0

## 2.9.0

### Patch Changes

- Updated dependencies [cd3d8ed]
  - @sap-ai-sdk/core@2.9.0

## 2.8.0

### Patch Changes

- @sap-ai-sdk/core@2.8.0

## 2.7.0

### Minor Changes

- 8616d5e: [Compatibility Note] Extract functionality around execution scheduling from the `ExecutionApi` to `ExecutionScheduleApi`.
- 8616d5e: [Compatibility Note] Remove the `BckndEvent` type.
- 8616d5e: [Compatibility Note] Split the `BckndArgoCDApplicationData` into `BckndArgoCDApplicationDataResponse` and `BckndArgoCDApplicationDataRequest`.

### Patch Changes

- Updated dependencies [b11b00c]
- Updated dependencies [56e9c3f]
- Updated dependencies [b12626b]
  - @sap-ai-sdk/core@2.7.0

## 2.6.0

### Patch Changes

- @sap-ai-sdk/core@2.6.0

## 2.5.0

### Patch Changes

- @sap-ai-sdk/core@2.5.0

## 2.4.0

### Patch Changes

- Updated dependencies [2e1d2c2]
  - @sap-ai-sdk/core@2.4.0

## 2.3.0

### Patch Changes

- @sap-ai-sdk/core@2.3.0

## 2.2.0

### Minor Changes

- 58464e9: [feat] Update `ai-api` package with the new specification (2509b).

### Patch Changes

- Updated dependencies [6100bca]
- Updated dependencies [5225275]
- Updated dependencies [347eac1]
  - @sap-ai-sdk/core@2.2.0

## 2.1.0

### Patch Changes

- Updated dependencies [0cf7d80]
  - @sap-ai-sdk/core@2.1.0

## 2.0.0

### Minor Changes

- 14745de: [New Functionality] Add `resolveDeploymentUrl()` function to resolve the deployment URL that matches the given criteria.

### Patch Changes

- Updated dependencies [500c0dd]
- Updated dependencies [9e1c43a]
  - @sap-ai-sdk/core@2.0.0

## 1.17.0

### Patch Changes

- @sap-ai-sdk/core@1.17.0

## 1.16.0

### Patch Changes

- @sap-ai-sdk/core@1.16.0

## 1.15.0

### Patch Changes

- Updated dependencies [5307dd0]
  - @sap-ai-sdk/core@1.15.0

## 1.14.0

### Patch Changes

- @sap-ai-sdk/core@1.14.0

## 1.13.0

### Patch Changes

- Updated dependencies [a6ba3af]
  - @sap-ai-sdk/core@1.13.0

## 1.12.0

### Patch Changes

- @sap-ai-sdk/core@1.12.0

## 1.11.0

### Patch Changes

- Updated dependencies [627a152]
  - @sap-ai-sdk/core@1.11.0

## 1.10.0

### Patch Changes

- Updated dependencies [6f28f47]
  - @sap-ai-sdk/core@1.10.0

## 1.9.0

### Patch Changes

- bfed500: [Fixed Issue] Add missing cause in the error object for failing HTTP requests by using `ErrorWithCause`, providing more context for debugging.

  [Compatibility Note] Due to the introduction of `ErrorWithCause`, `AxiosError` is now wrapped inside the `cause` property.
  For example, use `error.cause.response.data` instead of `error.response.data` to access the error response from the server.

- Updated dependencies [bfed500]
  - @sap-ai-sdk/core@1.9.0

## 1.8.0

### Minor Changes

- 09b0d2d: [Fixed Issue] Consider destination when resolving deployment ids.
- 1731104: [Compatibility Note] Update AI API spec to 2501b release.
  The `kubesubmitV4GenericSecretsGet` function is renamed to `kubesubmitV4GenericSecretsGetAll`.

### Patch Changes

- @sap-ai-sdk/core@1.8.0

## 1.7.0

### Patch Changes

- @sap-ai-sdk/core@1.7.0

## 1.6.0

### Patch Changes

- @sap-ai-sdk/core@1.6.0

## 1.5.0

### Minor Changes

- b4a5506: [New Functionality] Add support for providing custom destination for AI Core besides using environment variable and service binding.

### Patch Changes

- Updated dependencies [b4a5506]
  - @sap-ai-sdk/core@1.5.0

## 1.4.0

### Patch Changes

- @sap-ai-sdk/core@1.4.0

## 1.3.0

### Patch Changes

- @sap-ai-sdk/core@1.3.0

## 1.2.0

### Patch Changes

- @sap-ai-sdk/core@1.2.0

## 1.1.0

### Minor Changes

- 5bd2e4d: [Compatibility Note] Move `modelsGet()` from `ModelApi` to `ScenarioApi`, and remove `ModelAPI`.
- 5bd2e4d: [Fixed Issue] Fix `AiExecutionModificationResponseList` type to correctly represent an array of responses or errors.
- 771f986: [Fixed Issue] Fix sending the correct resource group headers when custom resource group is set.
- 5bd2e4d: [Improvement] Add `kubesubmitV4ResourceQuotaGetDeploymentQuota()` function in `DeploymentApi` to get details about quota and usage for deployments.
  Additionally introduce two new types `BckndDeploymentQuotaItem` and `BckndDeploymentResourceQuotaResponse`.

### Patch Changes

- 506a1e4: [Fixed Issue] Fix missing and unused dependencies.
- Updated dependencies [506a1e4]
- Updated dependencies [771f986]
  - @sap-ai-sdk/core@1.1.0

## 1.0.0

### Major Changes

- ba9133b: [New Functionality] Provide an HTTP wrapper to consume the [AI Core Rest APIs](https://api.sap.com/api/AI_CORE_API/overview). It is powered by the SAP Cloud SDK OpenAPI generator.

### Patch Changes

- @sap-ai-sdk/core@1.0.0

## 0.1.0

### Patch Changes

- Updated dependencies [4d5edc7]
  - @sap-ai-sdk/core@0.1.0
