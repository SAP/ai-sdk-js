# @sap-ai-sdk/openai

## 2.19.2

## 2.19.1

## 2.19.0

## 2.18.0

## 2.17.0

## 2.16.0

### Minor Changes

- 875e285: [compat] Raise the minimum required openai package version to 7.5.0.

### Patch Changes

- Updated dependencies [0da56e2]
- Updated dependencies [3483acb]
- Updated dependencies [94b36e5]
- Updated dependencies [4b2c014]
  - @sap-ai-sdk/core@2.16.0
  - @sap-ai-sdk/ai-api@2.16.0

## 2.15.0

### Minor Changes

- a5407c8: [feat] Add experimental OpenAI Realtime API (speech-to-speech) support for `gpt-realtime` via the `@sap-ai-sdk/openai/realtime` sub-path export.

### Patch Changes

- Updated dependencies [a5407c8]
  - @sap-ai-sdk/core@2.15.0
  - @sap-ai-sdk/ai-api@2.15.0

## 2.14.0

### Patch Changes

- 016edcd: [fix] Fix OpenAI client types to allow passing objects with model deployment details (model name + model version, deployment ID and/or resource group) instead of just model names.
- Updated dependencies [cca7edd]
- Updated dependencies [cca7edd]
  - @sap-ai-sdk/core@2.14.0
  - @sap-ai-sdk/ai-api@2.14.0

## 2.13.0

### Minor Changes

- fea1c3f: [feat] Allow setting a model or deployment configuration per request.

### Patch Changes

- Updated dependencies [11baf52]
- Updated dependencies [cb8ffe7]
- Updated dependencies [a8c9b29]
- Updated dependencies [6542a2a]
  - @sap-ai-sdk/core@2.13.0
  - @sap-ai-sdk/ai-api@2.13.0

## 2.12.0

### Minor Changes

- 0f10482: [feat] Add new experimental `@sap-ai-sdk/openai` package with a SAP AI Core-aware OpenAI client.
  The client wraps the OpenAI SDK and handles authentication and deployment resolution against SAP AI Core.

### Patch Changes

- Updated dependencies [0f10482]
- Updated dependencies [e944aa1]
- Updated dependencies [2faf4a8]
  - @sap-ai-sdk/core@2.12.0
  - @sap-ai-sdk/ai-api@2.12.0
