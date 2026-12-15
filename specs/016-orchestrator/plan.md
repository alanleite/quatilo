# Implementation Plan: The Orchestrator, up to the merge

**Git Branch**: `016-orchestrator` | **Feature Directory**: `specs/016-orchestrator` | **Date**: 2026-12-08 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/016-orchestrator/spec.md`

## Summary

`apps/orchestrator` becomes the Orchestrator of `docs/architecture/orchestrator.md`, up to the merge. One process, `orchestrator serve --workspace <folder>`, runs two loops on one database pool: the fact reader `orchestrator`, which starts execution runs from listeners and decides each step's end from the Runner's `run.attempt-ended`, and the merge watcher, which observes the pull requests of every run waiting in its `merge` step through the CodeHost port and updates, merges or sends back. Every decision is a pure function over one execution run; use cases perform it through ports in one transaction. Session steps go out as `session.run` work items carrying the artifact's branch in a `code` part, the shape spec 015 gives the Runner; the outcome file is read from the content store. The code host is a port with a GitHub adapter, read with one token from the workspace's `.env`, and an in-memory fake; a local stand-in of GitHub's API, backed by the fake's state, lets the adapter pass the same contract suite and the end-to-end test run the Orchestrator's real process with no network. `quatilo up` starts the process. Studio's `step.finished` gains the files of the finished version, so the Orchestrator learns what to hand a session from facts alone.

## Technical Context

**Language/Version**: TypeScript and Bun (see `docs/architecture/decisions.md`)

**Primary Dependencies**: existing only: `zod`, `postgres`, `js-yaml`, `@quatilo/contracts`, `@quatilo/fact-log`, `@quatilo/work-queue`, `@quatilo/content-store`. GitHub's REST API through `fetch` in the adapter; no GitHub client library. Git only in tests, through the `git` command, to stand for the Runner and the code host's merges.

**Storage**: PostgreSQL: the Orchestrator's tables in `apps/orchestrator/sql/schema.sql`, applied after Studio's by `bun run db:recreate`, granted to `quatilo_components`; its facts in the fact log; its work in the work queue.

**Testing**: Bun fast tests for the domain and the use cases, with the in-memory fakes; integration tests only for adapters, each port's contract suite against real infrastructure (see `docs/architecture/code.md`); deterministic scripts, and `bun run check`. The end-to-end test runs the Orchestrator's and Studio's processes on the development database, plays the Runner on the real queue over local bare Git repositories, and serves the code host's API from a local stand-in.

**Critical invariants**:

- CI-001 (approval): `test/domain/approval.test.ts` gives the decision a finished step with a mismatched, stale and missing approval; `test/app/execution.test.ts` checks no work item is enqueued and the run is cancelled; the end-to-end test writes a stale approval and sees no work item. Proof: make the decision accept every finished step and see the three tests fail.
- CI-002 (outcome): `test/domain/outcome.test.ts` and `test/domain/next-step.test.ts` give a missing, malformed and unknown outcome, a failed result and a given-up item; each must count as failed. Proof: let a missing outcome count as done and see them fail.
- CI-003 (lost merge answer): `test/app/merge.test.ts` makes the fake answer a merge as unknown, then reports the pull request merged or open; the run records it merged without a second merge call, or merges once more; unreadable stops the run. Proof: retry the merge without reading first and see the call count assertion fail.
- CI-004 (ready together, in order): `test/domain/merge.test.ts` gives two pull requests with one not ready and expects no merge, and both ready with `web` depending on `api` and expects `api` first; the end-to-end test reads the stand-in's merge order. Proof: merge each ready pull request on its own and see them fail.
- CI-005 (token): the GitHub adapter's contract test seeds a token and checks that no fact, work item, store row or captured log line holds it; `test/app/execution.test.ts` checks every enqueued payload. Proof: put the token in the step's input and see them fail.

**Target Platform**: macOS and Linux machines running Quatilo with Bun, next to PostgreSQL.

**Project Type**: a long-running service with no port of its own (a component), plus contract changes.

**Performance Goals**: none beyond the Pilot: one fact per transaction as Studio's reader; the merge watcher observes every 30 seconds by default.

**Constraints**: no call to Studio or a Runner; no code read or stored; no paid model request in tests; no network in tests.

**Scale/Scope**: the Pilot: one company, a handful of artifacts and repositories, one Runner.

## Constitution Check

Gate: must pass before Phase 0 research. Re-check after Phase 1 design.

- I. Platform, Not Methodology: pass. Listeners, executions, steps, skills, limits and services are workspace files; no step name, flow name or skill is in code. The `merge` step is a generic declared step.
- II. AI Builds, People Decide: pass. The execution's steps finish by their outcome with no person in the middle; nothing asks a person to review code; the Orchestrator records no approval and no artifact version (FR-021).
- III. Only Approved Work Runs: pass. Approvals are checked from the fact log at every dispatch (FR-008, CI-001); every start, end, return, merge, cancel and stop is a fact (FR-020).
- IV. Deterministic Validation; Unknown Is Not Success: pass. A missing outcome is a failure (CI-002), a lost merge answer is checked before acting (CI-003), a check that exists and has not reported is not ready; every acceptance criterion is a test.
- V. Safe Effects in Production: not applicable; no deploy, flag or production effect in this delivery. The merge is the only effect, recorded before and after, never reverted automatically.
- VI. Isolated, Least-Access Agent Sessions: pass. The Orchestrator reads the token from `.env`; `quatilo up` supplies the Runner with a private copy outside the workspace and the session receives neither. The token never enters a work item, a fact, the store or a log (CI-005).
- VII. Open, Vendor-Neutral and API-First: pass. The code host is a port; GitHub is its first adapter, as decided. No Studio API change in this delivery.
- VIII. Evidence Over Claims: pass. The end-to-end test runs real processes with the Runner and GitHub played by tests: the pull request labels them as simulated, and real GitHub stays unverified until the Pilot's sandbox repositories.
- IX. Simplicity and Small Steps: pass. One aggregate per execution run kept as one JSON document; the split of the delivery keeps Studio's API and the web app out; no new cross-cutting technology.

## Project Structure

### Documentation (this feature)

```text
specs/016-orchestrator/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── workspace.md      # listeners, executions, services, orchestrator.yaml, .env
│   ├── session.md        # the session.run the Orchestrator enqueues, and outcome.json
│   ├── facts.md          # the Orchestrator's facts, and step.finished's files
│   └── code-host.md      # the CodeHost port and the GitHub calls behind it
└── tasks.md
```

### Source Code (repository root)

```text
apps/orchestrator/
├── AGENTS.md
├── package.json                      # dependencies: contracts, fact-log, work-queue, content-store, postgres, zod, js-yaml
├── sql/schema.sql                    # execution_runs, execution_work_items
├── src/
│   ├── domain/
│   │   ├── workspace.ts              # listener, execution, service, options schemas; dependency order
│   │   ├── listeners.ts              # which listeners a fact matches
│   │   ├── approval.ts               # approved versions from an artifact's facts, or why not
│   │   ├── outcome.ts                # parse outcome.json; unknown is failed
│   │   ├── run.ts                    # the execution run aggregate and its states
│   │   ├── decisions.ts              # start, dispatch, step ended, send back, cancel, stop, finish
│   │   ├── merge.ts                  # merge step: observation in, action out
│   │   ├── request.ts                # the session.run event and the step's input
│   │   ├── facts.ts                  # the Orchestrator's facts as events
│   │   ├── command.ts                # command-line arguments
│   │   └── errors.ts
│   ├── app/
│   │   ├── context.ts                # ports, workspace reading, perform a decision
│   │   ├── handle-fact.ts            # the reader's handler: listeners and attempt ends
│   │   └── watch-merges.ts           # one pass of the merge watcher
│   ├── adapters/
│   │   ├── postgres-orchestrator-store.ts
│   │   ├── queue-work-requests.ts
│   │   ├── log-facts.ts
│   │   ├── postgres-content.ts
│   │   ├── folder-workspace.ts
│   │   ├── github-code-host.ts
│   │   ├── system-clock.ts
│   │   └── uuid-ids.ts
│   ├── testing/                      # <port>.fake.ts and <port>.contract.ts for each port, fake-database.ts, fixtures.ts
│   ├── ports.ts
│   └── main.ts                       # serve: the reader and the merge watcher
└── test/
    ├── domain/*.test.ts
    ├── app/*.test.ts                 # use cases with the fakes
    ├── *.contract.test.ts            # suites on the fakes
    ├── example-workspace.test.ts
    └── integration/
        ├── *.contract.test.ts        # suites on PostgreSQL, the folder and the GitHub stand-in
        ├── github-stand-in.ts        # GitHub's API over the fake code host's state
        ├── runner-player.ts          # plays the Runner on the queue over local bare repositories
        └── orchestrator.e2e.test.ts  # Studio's and the Orchestrator's processes, end to end

packages/contracts/src/domain/types/
├── orchestrator-facts.ts             # new
├── session-run.ts                    # optional `code` part
└── studio-facts.ts                   # step.finished gains optional `files`
apps/studio/src/domain/decisions.ts   # step.finished carries the version's files
apps/cli/src/app/up.ts                # starts the Orchestrator
scripts/db-recreate.ts                # appends apps/orchestrator/sql/schema.sql
examples/workspace/                   # listener, execution, services, skills, .gitignore
docs/                                 # orchestrator.md, build.md, releases.md, workspace.md, how-we-work.md
```

**Ports**:

| Port | Adapter | Fake and suite | Contract tests |
| ---- | ------- | -------------- | -------------- |
| OrchestratorStore | `postgres-orchestrator-store.ts` | `orchestrator-store.fake.ts`, `orchestrator-store.contract.ts` | `test/` and `test/integration/` |
| WorkRequests | `queue-work-requests.ts` (`@quatilo/work-queue`) | `work-requests.fake.ts`, `.contract.ts` | both |
| Facts | `log-facts.ts` (`@quatilo/fact-log`; writes, reads an artifact's facts, sets the reader's first position) | `facts.fake.ts`, `.contract.ts` | both |
| ContentStore | `postgres-content.ts` (`@quatilo/content-store`, read only) | `content-store.fake.ts`, `.contract.ts` | both |
| Workspace | `folder-workspace.ts` | `workspace.fake.ts`, `.contract.ts` | both |
| CodeHost | `github-code-host.ts` | `code-host.fake.ts`, `.contract.ts` | `test/` on the fake; `test/integration/` on the adapter against the stand-in |
| Clock | `system-clock.ts` | `clock.fake.ts`, `.contract.ts` | both |
| Ids | `uuid-ids.ts` | `ids.fake.ts`, `.contract.ts` | both |

The fakes of OrchestratorStore, WorkRequests and Facts share one in-memory database, as Studio's do, so they roll back together. ContentStore is not in the page's port table; the Orchestrator needs it to read the outcome file, so the page gains the row. Scripts is out of this delivery.

**Structure Decision**: one app, `apps/orchestrator`, in the layout of `docs/architecture/code.md`, as Studio is built. The aggregate is the execution run, one row per run with its state as a JSON document validated by a Zod schema at the boundary; a second table maps each work item to its run. The reader's handler and the merge watcher each load one run with its row locked, decide, and perform in one transaction; code host calls happen outside transactions, recorded before and after (research R6).

## Complexity Tracking

No violation.
