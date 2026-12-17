# Feature Specification: Pull requests merged or closed outside Quatilo

**Feature Directory**: `specs/112-merged-outside`

**Created**: 2026-12-17

**Status**: Implemented

**Input**: Issue [#30](https://github.com/alanleite/quatilo/issues/30), approved by the maintainer and relayed by the lead (translated from Portuguese): "When a flow ends at the pull request and a person merges or closes it directly on GitHub, Quatilo never learns of it. The Orchestrator, which already holds the GitHub credential, follows every pull request an execution run opened until it is merged or closed, even without a merge step, with the mechanism it already uses to follow pull requests; no webhook or new credential. On a merge or a close it records a fact, with who and when when GitHub says, and the API shows the pull request's real state: merged or closed. A merged pull request: Reopen is no longer offered on that artifact's steps. Closed without merging: Reopen stays available. The Studio web app shows Merged or Closed where it shows the pull request's state now. Pull requests merged before the upgrade are recognized at the first check after it, without editing history; only new facts."

## Clarifications

Decided in this session under the lead's delegation, from what the code does now; none reopens a maintainer decision.

- Q: What does the Orchestrator do today? → A: It reads pull requests only for an execution run in its `merge` step (`watch-merges.ts`, `runsInMerge`). A run with no merge step finishes with its pull requests open, and nothing reads them again. Studio freezes an artifact on any `pull-request.merged`, so recording that fact is what removes Reopen.
- Q: How does it follow? → A: With the merge watcher's polling, in the same loop and at the same interval (`mergePollSeconds`). One GitHub read per followed pull request per pass, and one more when it finds one closed, to learn who closed it.
- Q: Which pull requests? → A: Every one the Runner reported with `run.pull-request-ready` for a work item of an execution run, while the run that last reported it is not going. A going run's pull requests belong to the run: the merge step already reads them, and the follow starts when the run ends, is cancelled or stops.
- Q: Which facts? → A: A merge is `pull-request.merged`, the fact every reader already knows, with a new optional field `outside: { by, at }`: the code host's login of who merged it and when, each null when GitHub does not say. A close without a merge is a new fact, `pull-request.closed-outside`, with the pull request, `by` and `at`. `pull-request.closed` keeps its meaning: the Orchestrator closed it after a reopening.
- Q: How does the API show it? → A: The artifact's activity (`GET /artifacts/{id}/events`) carries both facts with their fields, as it carries every pull request fact; the step's `reopen` answers `artifact-frozen` after a merge. No new endpoint or field.
- Q: Pull requests from before the upgrade? → A: An ordered migration creates the Orchestrator's table of followed pull requests, and a fact reader of its own, `orchestrator-pull-requests`, fills it by reading the log from its first fact: each reported pull request with no later merge or close. Only the fact-log package reads its tables (`architecture:check`), so the migration does not read facts. The first pass after the reader catches up reads them and records what they show now.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - A person merges the pull request on GitHub (Priority: P1)

**Acceptance Scenarios**:

1. **Given** an execution run with no merge step that finished with its pull request open, **When** a person merges it on GitHub, **Then** at its next pass the Orchestrator records `pull-request.merged` with the commit and `outside` naming who merged it and when, and stops following it.
2. **Given** that fact, **Then** the artifact's activity shows the pull request merged, the Studio web app shows **Merged**, and Studio no longer offers Reopen on the artifact's steps.

### User Story 2 - A person closes it without merging (Priority: P1)

1. **Given** the same run, **When** a person closes the pull request on GitHub, **Then** the Orchestrator records `pull-request.closed-outside` with who closed it and when, the Studio web app shows **Closed**, and Reopen stays available.

### User Story 3 - Pull requests from before the upgrade (Priority: P1)

1. **Given** a database with a pull request reported and merged on GitHub before the upgrade, **When** the migration runs and the Orchestrator makes its first pass, **Then** it records `pull-request.merged` for it; facts already recorded do not change, and a pull request whose merge or close Quatilo already recorded is not followed.

### Edge Cases

- A pull request still open is read again at the next pass; nothing is recorded.
- A code host that does not answer is a line for the operator; the pull request is read again at the next pass.
- A pull request of a going run, or of a run in its merge step, is not read by the follow.
- A service no longer declared in the workspace is a line for the operator.
- A reopening that closes a followed pull request records only `pull-request.closed`.

## Requirements *(mandatory)*

- **FR-001**: The Orchestrator MUST follow every pull request reported by `run.pull-request-ready` for its work items until it records its merge or close.
- **FR-002**: It MUST read a followed pull request only while the execution run that last reported it is not going, at every pass of the merge watcher.
- **FR-003**: A merged pull request MUST be recorded as `pull-request.merged` with `outside: { by, at }`; a closed one as `pull-request.closed-outside` with `by` and `at`.
- **FR-004**: The pull requests reported before the upgrade with no later merge or close MUST be followed, through an ordered migration and a reader of the whole log, without changing a fact.
- **FR-005**: Studio's activity MUST carry both facts with their fields; a merge MUST freeze the artifact, a close MUST NOT.
- **FR-006**: The Studio web app MUST show Merged, Closed, or Open for a finished run whose pull request is still open.
- **FR-007**: Architecture, Product, Status and the Orchestrator's contracts MUST describe it.

## Out of Scope *(mandatory)*

- Webhooks, new credentials or new permissions.
- Changing what a merge step does with a pull request merged outside it.
- A new API endpoint or field beyond the facts in the activity.

## Deployment Context *(mandatory)*

The Orchestrator with the company's GitHub App or token, Studio and its web app, sharing one PostgreSQL database; an existing database applies the ordered migration before the components start.

## Critical Invariants *(mandatory)*

- Facts are never changed: the upgrade adds rows to the Orchestrator's own table and new facts only.
- No fact, row or log line holds a credential.
- The merge step's behavior is unchanged.

## Success Criteria *(mandatory)*

- **SC-001**: Fast tests prove the follow on the fakes: merged outside, closed outside, still open, unreachable, a going run, a reopening, and the facts the reader reads.
- **SC-002**: Focused PostgreSQL tests prove the store, the migration's backfill and the whole path: a merge outside records the fact and freezes the artifact, a close leaves Reopen available.
