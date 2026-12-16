# Implementation Plan: Reopen a finished step, and readable pull requests

**Branch**: `110-reopen-step` | **Spec**: [spec.md](spec.md)

## Summary

Studio reopens a finished step of the newest flow run by starting a new flow run that copies the reopened one and supersedes it. The Orchestrator closes the artifact's open pull requests and deletes its branch when it reads `step.reopened`. It drops lost approvals and gives every code session the pull request's title, links and footer. The Runner builds the description from those and the session's `pull-request.json`.

## Constitution and decisions check

- **Pure domain, ports**:
  - The decisions are pure functions: `reopenStep`, `reopenOption` and `executionHold` in Studio, the approvals filter and the pull request text in the Orchestrator, and the parser and description in the Runner.
  - The use cases call them through the ports.
  - New port functions: `StudioStore.executionHold`, `CodeHost.closePullRequest` and `CodeHost.deleteBranch` in the Orchestrator, and `ensurePullRequest`'s `update` in the Runner. Each has a real adapter, a fake and its contract suite.
- **No calls between components**: Studio records `step.reopened`. The Orchestrator reacts to that fact. The Runner receives the pull request text in the work item.
- **History never edited**: the reopened run's rows stay. The new run copies its versions, inputs, comments and reactions, and the facts are appended.
- **Only people approve**: carried steps keep their approvals from the reopened run. Every later step needs new `version.approved` facts. The Orchestrator ignores approvals a `version.approval-lost` cancelled.

## Components

| Part | Changes |
| ---- | ------- |
| `packages/contracts` | `step.reopened`, `version.approval-lost`, optional `title` on `flow-run.finished`, `pull-request.closed`, and `code.pullRequest` on `session.run`, with their exported schemas |
| `apps/studio` | The flow's `reopen`, the `superseded` state and `reopened` origin of a flow run, `reopenStep`, `executionHold`, the route, the views, the round's `reopened` input, the refusals on a superseded run, migration `006-studio-reopen-step`, the PostgreSQL adapter, the fake, the contract and `openapi.yaml` |
| `apps/orchestrator` | The approvals filter, the built-in reaction to `step.reopened`, the code host's comment, close and delete, `pullRequest.titlePrefixes`, `QUATILO_STUDIO_WEB_URL`, the pull request text on every code dispatch, from scratch after a reopened run, and the squash commit title |
| `apps/runner` | `pull-request.json`, the description, and updating an open pull request |
| `apps/studio-web` | Reopen with a reason on the step page, the refusal messages, and the superseded and reopened history and activity lines |
| `examples/workspace` | `reopen` on `change` and `fix`, `tags: [feature]` on `change`, `pullRequest.titlePrefixes` on `implement`, and the skills write `pull-request.json` |
| Docs | Product Concepts and Workspace; Architecture Studio, Orchestrator, Runner and Build your own app; Build status; the contracts of specs 007, 015 and 016 |

## Tests

- **Fast**: Studio's reopen API on the fakes (the last step, a middle step, approvals under the rule, the refusals, the superseded run, a late round result), the execution hold and activity, the Orchestrator's approvals, cleanup and pull request text, the Runner's file, description and update, and the web app's decisions and screens.
- **Focused PostgreSQL integration**:
  - the StudioStore contract and the migration test;
  - the Orchestrator's code host contract and the integration tests the reaction touches;
  - the Runner's code host contract and code session end to end;
  - the web app's API contract against Studio.
- `bun run check:fast` and `bun run docs:check`.
