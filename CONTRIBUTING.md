# Contributing

When contributing to this repository, please first discuss the changes you wish to make through an issue, email, or any other method with the owners of this repository.

All members of the project community must abide by the [SAP Open Source Code of Conduct](https://github.com/SAP/.github/blob/main/CODE_OF_CONDUCT.md).
Instances of abusive, harassing, or otherwise unacceptable behavior may be reported by contacting [a project maintainer](.reuse/dep5).

Once you are ready to make a change, please test it appropriately, create a pull request and describe your change in the pull request.
The owners of the repository will review your changes as soon as possible.

## Prerequisites

See the [Prerequisites](README.md#prerequisites) section in the README.

## Terminology

**SAP Cloud SDK for AI** is the official product name of this SDK.
It is published to npm under the `@sap-ai-sdk/*` scope (e.g. `@sap-ai-sdk/foundation-models`).

You will also see `@sap-cloud-sdk/*` packages (e.g. `@sap-cloud-sdk/http-client`, `@sap-cloud-sdk/connectivity`) in imports and dependencies.
These belong to the [SAP Cloud SDK for JavaScript](https://sap.github.io/cloud-sdk/) — a separate product that this SDK builds on for HTTP and connectivity handling.
They are not part of this repository.

## Project Structure

This project contains multiple packages, that are managed using pnpm workspaces.
Productive packages are located in the `packages` directory, test packages are located in the `tests` directory.
Some of the packages are interdependent, therefore pnpm install won't work from within those packages.
Run `pnpm install` in the root directory instead.

## Testing

All (new) functionality shall be covered by tests.

### Unit Tests

Unit tests test specific modules of a package, units that are tested for behavior.
You can run all unit tests by executing:

```bash
pnpm test:unit
```

To run unit tests for a specific package add the workspace name to the command.
For the ai-api package this would be:

```bash
pnpm ai-api test
```

### Type Tests

As this project is written in TypeScript, it will be consumable by other TypeScript projects.
We use `tsd` to test that our resulting API meets our expectations.
The type tests are located at [`tests/type-tests`](./tests/type-tests).

To run the type tests, execute:

```bash
pnpm test:type
```

### E2E tests and smoke tests(locally)

The E2E tests are based on a locally running server providing a REST interface using OpenAPI.
This server is used by the E2E tests located at [tests/e2e-tests](./test-packages/e2e-tests).

**Attention** The imports in the E2E tests use the root packages e.g. `@sap-ai-sdk/ai-api` to mimic the way a customer would use it.
Thus, if you made code changes in one of the packages you need to run `pnpm compile` to make the changes take effect.

Before running the E2E tests, ensure that you have a `.env` file located in the `tests/e2e-tests` and `tests/smoke-tests` folders.

Inside the `.env` file, define an `AICORE_SERVICE_KEY` variable and initialize it with the service binding of `aicore`. You can obtain this binding from the `VCAP_SERVICES` environment variable or from the service key defined in your SAP BTP subaccount.

To run the tests, use the following command:

```bash
pnpm test:e2e
pnpm test:smoke
```

## Linting

To fix all linting issues, run:

```bash
pnpm lint:fix
```

## Releases

Create release notes with `pnpm changeset`; inspect planned releases with `pnpm changeset status`.

To release a new version, ensure that the following prerequisites are met:

- The smoke tests are passing.
- There are changesets under the `.changeset` directory.
  Without changesets, there should be nothing to release.

If this is the case, follow these steps:

1. **Review and merge the release PR**: The `release-pr` workflow creates a draft Changesets release PR or updates the existing one after changesets reach `main`.
   Mark it ready for review and check the target version and changelogs, including any major version bump, before merging.
   After the merge, the workflow creates a tag, a draft GitHub release and the documentation release-notes PR.
2. **Publish to npm**: Find the draft release in the [GitHub releases](https://github.com/SAP/ai-sdk-js/releases), check the release notes, and press **Publish release**.
   This triggers the `publish-release` workflow, which runs `pnpm changeset publish` to publish the new version to [`npmjs.com`](https://www.npmjs.com/settings/sap-ai-sdk/packages).

Finally, check that everything is published as expected on npm.

### How to Roll Back Releases

Once a release is published on npm, you can no longer take it back.
To fix issues in published packages, you need to publish a new version.

If you find an issue with the release or something fails before publishing, you can revert the release.
Make sure to:

- Revert the merged release PR.
- Delete the draft release.
- Delete the version tag.

Then you can fix the error and try again from the state before the release.

## Contributing Code or Documentation

You are welcome to contribute code in order to fix a bug or to implement a new feature that is logged as an issue.

The following rules govern code contributions:

- Contributions must be licensed under the [Apache 2.0 License](./LICENSE)
- Due to legal reasons, contributors will be asked to accept a Developer Certificate of Origin (DCO) when they create the first pull request to this project.
  This happens in an automated fashion during the submission process.
  SAP uses [the standard DCO text of the Linux Foundation](https://developercertificate.org/).

Also make sure to follow our [style guide](./STYLEGUIDE)

## Contributing with AI-generated Code

As artificial intelligence evolves, AI-generated code is becoming valuable for many software projects, including open-source initiatives.
While we recognize the potential benefits of incorporating AI-generated content into our open-source projects, there are certain requirements that need to be reflected and adhered to when making contributions.

Please see our [Guideline for AI-generated code contributions to SAP Open Source Software Projects](https://github.com/SAP/.github/blob/main/CONTRIBUTING_USING_GENAI.md) for more details.
