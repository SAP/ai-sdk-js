---
"@sap-ai-sdk/orchestration": minor
---

[new] Add an experimental `Orchestration` client with a fluent builder API.
Construct it with connection information only (`new Orchestration(options?)`, where `options` is a `ResourceGroupConfig`, a `DeploymentIdConfig`, or a `{ destination }` object), then use its `completion` property.
Call `completion.create({ model, messages })` to send a request, or choose a source for the non-prompt configuration first.
`completion.withModules(modules)` adds `filtering`, `masking`, `grounding`, and `translation` to a single request.
`completion.withModules([modulesA, modulesB])` pairs one module configuration with each fallback entry by position.
`completion.withConfigRef(ref)` starts from a stored configuration, and `.withModules(overrides)` merges module overrides on top of it.
The prompt is supplied per call through `create`: `model` plus either inline `messages` (with optional `defaults`, `response_format`, and `tools`) or a remote `template_ref`.
Fallback chains carry one prompt per fallback under `promptConfigs`.
`completion.post(body)` sends a complete request body, given as an object or a JSON string.
Streaming is enabled with `create({ stream: true })`, whose return type is overloaded on the `stream` option.
The existing `OrchestrationClient` is unchanged.
