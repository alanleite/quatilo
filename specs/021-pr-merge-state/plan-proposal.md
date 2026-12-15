# Plan proposal: Pull request readiness

**Status**: Approved by maintainer Alan on 2026-12-08, including option A (wait for `unstable` without a failed commit status) and the precedence below.

The Orchestrator owns the behavior. Keep the GitHub pull and commit-status reads; remove only the check-runs read. Change the code-host observation and merge domain as needed; preserve the existing fake and shared contract. No new dependency, storage, authentication or use case.

## Proposed state mapping

The table assumes an open, non-draft pull request. Precedence matches the current domain: a false `mergeable` or failed commit status takes the failure path first; an unreadable PR waits; `behind` requests an update once per head even if `mergeable` is null or statuses are pending; then readiness requires true `mergeable`, no block, all commit statuses passed, and the existing approval. A pending or incomplete status list prevents merge. A draft or blocked PR that is also behind currently still gets an update.

| GitHub `mergeable_state` | Proposed behavior | Difference from current code |
| --- | --- | --- |
| `clean` | Ready if `mergeable` is true and all existing status and approval gates pass. | No check-run details are read; GitHub branch protection still enforces required checks at merge. |
| `unstable` | Wait, unless a separately read commit status has failed, which follows the existing failure path. | A failed check run previously triggered failure and `onFail`; the aggregate does not identify which check failed. |
| `blocked` | Wait for the existing timeout. | Existing behavior, except individual check-run failures are no longer available to trigger `onFail`. |
| `behind` | Request the existing branch update once per head unless timed out, including when `mergeable` is null, then wait for readiness again. | Existing behavior; failed commit statuses and conflicts retain precedence. |
| `dirty` | Existing conflict failure: `onFail` before any PR has merged; stop/fail after a partial merge. | Existing behavior. |
| `draft` or `draft: true` | Wait for the existing timeout. | Existing behavior. |
| `unknown`, null, absent, or an unrecognized value | Wait for the existing timeout; never infer readiness from `mergeable: true` alone. | Current code can treat an unknown state as ready if `mergeable` is true and its checks pass. |

The aggregate is not assumed to convey a named failure. Waiting may time out a failed check run instead of triggering `onFail`.

## Verification after approval

Cover each state and combinations with failing/pending statuses, null mergeability, API failures and malformed responses in adapter/domain tests. Verify no check-run request is made and preserve incomplete-status handling. Update `specs/016-orchestrator/contracts/code-host.md`, architecture and Build status; review screenshots of every changed site page in the disposable browser pool. Run the required Spec Kit checks and two-model reviews, then full `bun run check` with the approved credentials configuration. No staging or real test repositories.
