# Implementation Plan: Pull requests merged or closed outside Quatilo

**Branch**: `112-merged-outside` | **Spec**: [spec.md](spec.md) | **Issue**: [#30](https://github.com/alanleite/quatilo/issues/30)

## Summary

The Orchestrator keeps a table of the pull requests it follows, filled by a fact reader of its own, `orchestrator-pull-requests`, from the Runner's `run.pull-request-ready` and emptied by any recorded merge or close. That reader reads the log from its first fact, which also covers pull requests from before the upgrade. After each merge watcher pass the Orchestrator reads the followed pull requests no going run owns and records a merge outside as `pull-request.merged` with `outside`, or a close as `pull-request.closed-outside`. Studio projects both facts; its freeze already follows `pull-request.merged`.

## Technical Context

Bun and TypeScript in `apps/orchestrator`, `apps/studio`, `apps/studio-web` and `packages/contracts`; PostgreSQL 17. Follows `docs/architecture/code.md` and `docs/architecture/decisions.md`: the fact a pull request's end makes is a pure function; the store and the code host are ports with an adapter, a fake and a contract suite.

## Design

- `packages/contracts`: `pull-request.merged` v1 gains the optional `outside: { by, at }`, a compatible change; `pull-request.closed-outside` v1 is new. `bun run contracts:export` writes their schemas.
- `apps/orchestrator/src/domain/follow.ts`: `FollowedPull`, `PullState`, `endingFacts`, `ownsItsPulls` and `pullEnded`.
- Ports: OrchestratorStore `followPullRequest`, `unfollowPullRequest`, `followedPullRequest` (locked) and `pullRequestsToRead`; CodeHost `readState`: one `GET /pulls/{n}`, and `GET /issues/{n}` for `closed_by` when closed.
- `migrations/005-followed-pull-requests.sql`: `quatilo.followed_pull_requests`, keyed by artifact, service and number, with the run that last reported it and `since`, the order of that report. Registered as `005-orchestrator-followed-pull-requests`. It reads no fact: only the fact-log package reads its tables.
- `app/follow-pull-requests.ts`: `handlePullRequestFact`, the reader `orchestrator-pull-requests`, started in `serve` from the log's first fact, follows on `run.pull-request-ready` for one of its work items and unfollows on an ending fact later than the report. `followPullRequests` runs after `watchMerges` in `serve`'s loop: it reads each pull request outside a transaction, then locks the run and the row, checks no run of the artifact owns its pull requests, reads the artifact's facts and unfollows, recording the fact only when no merge or close was recorded since the report.
- `app/handle-fact.ts`: a reopening locks the row before closing and unfollows with its fact.
- Studio: `artifact-events.ts` projects `outside` and the new fact. The web app shows Open for a finished run's open pull request, Merged, and Closed, and describes both facts in the activity.

## Tests

- Fast: `apps/orchestrator/test/app/follow.test.ts` (merged, closed, unreachable, going run, recorded end, a service no longer declared, a reopening, a merge step's own merge), the OrchestratorStore and CodeHost contracts on the fakes, Studio's projection and reopen, the web app's merge state and activity, the contracts' schema lists.
- Focused PostgreSQL integration: the OrchestratorStore contract, the CodeHost contract on the GitHub stand-in, `follow-upgrade.test.ts` (the migration on an upgraded database and the first pass), and the end-to-end scenarios with Studio's and the Orchestrator's processes for a merge and a close made on the stand-in, with the activity and the step's `reopen`.

## Constitution Check

Pure decision in the domain, effects behind ports, no classes; facts are never changed, the migration only reads them; no new credential or permission; docs updated in Product, Architecture and Status.
