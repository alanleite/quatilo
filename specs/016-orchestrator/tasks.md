---

description: "Tasks for the Orchestrator, up to the merge (016)"
---

# Tasks: The Orchestrator, up to the merge

**Input**: `specs/016-orchestrator/spec.md`, `plan.md`, `research.md`, `data-model.md`, `contracts/`

**Tests**: fast tests with the fakes in `bun run test:fast`; the contract suites on the real adapters and the end-to-end test in `apps/orchestrator/test/integration/`, run one at a time on the shared development database; the full `bun run check` is the final gate. No paid request.

## Phase 1: Contracts and schema

- [x] T001 `packages/contracts`: the Orchestrator's nine facts in `src/domain/types/orchestrator-facts.ts`, registered; `session.run` gains the optional `code` part; `step.finished` gains the optional `files`; exported JSON Schemas regenerated (FR-020, FR-009, research R1, R5)
- [x] T002 [US1] Studio writes the finished version's files in `step.finished` (`apps/studio/src/domain/decisions.ts`), with a fast test (research R1)
- [x] T003 `apps/orchestrator/sql/schema.sql` (`execution_runs`, `execution_work_items`, grants to `quatilo_components`) appended to `scripts/db-recreate.ts`'s `schemaFiles` (research R4)
- [x] T004 `apps/orchestrator/package.json`, `AGENTS.md`, layout folders

## Phase 2: Domain (pure, fast tests first)

- [x] T005 [US1] `domain/workspace.ts`: listener, execution, service and options schemas, return limits (R12), one `merge` step and last (R14), dependency order and cycles, `.env` parsing with quotes; tests (FR-001 to FR-004)
- [x] T006 [US1] `domain/listeners.ts`: facts matched to listeners; tests (FR-002, FR-006)
- [x] T007 [US2] `domain/approval.ts`: approved versions or why not; tests for mismatched, stale, missing, a revision as the last reaction, no files (FR-008, CI-001)
- [x] T008 [US3] `domain/outcome.ts`: `outcome.json` parsing; tests for every shape and failure (FR-010, CI-002)
- [x] T009 [US1] [US3] `domain/run.ts`, `domain/decisions.ts`, `domain/request.ts`, `domain/facts.ts`: start, dispatch with the session.run event, step ended, send back within limits, cancel, finish; tests (FR-006 to FR-012, FR-020)
- [x] T010 [US4] `domain/merge.ts`: observation to action (wait, update, merge in order, send back with update, cancel, stop, resolve an unknown merge, timeout, nothing to merge, a service with no pull request, a closed one, blocked, unreachable means waiting, a conflict after a partial merge stops, the third refusal, the state reset on entry, a recorded pull request closed meanwhile, an update asked once per head, a refused update waits, a draft is blocked); tests (FR-013 to FR-018, CI-003, CI-004)

## Phase 3: Ports, fakes, contract suites

- [x] T011 `ports.ts` and, for OrchestratorStore, WorkRequests, Facts, ContentStore, Workspace, CodeHost, Clock and Ids, the fake and the contract suite in `src/testing/`, the shared fake database, and the suites on the fakes in `test/`

## Phase 4: Use cases

- [x] T012 [US1] [US2] [US3] `app/context.ts`, `app/handle-fact.ts`: start from a listener, the approval check before each dispatch, the attempt end read from content; tests with the fakes, including a fact read twice, a foreign work item, a result after cancel, a listener naming a missing or invalid execution, a workspace with no listeners, executions or services starting nothing, an artifact with a run going or stopped, the `setup` cancel (no token, a repository off the code host, a dependency cycle) before any dispatch (FR-005 to FR-012)
- [x] T013 [US4] `app/watch-merges.ts`: one pass over the runs in `merge`, effects recorded before and after; tests with the fake code host, including the lost answer, the partial merge, the approval checked before the merge step and before each merge, a restart in the middle of a merge, and invalid services at the merge step's start (FR-008, FR-013 to FR-018, CI-003)

## Phase 5: Adapters and process

- [x] T014 PostgreSQL adapters (store, work requests, facts with the artifact query and the first reader position, content) and their integration contract tests (FR-005, R3)
- [x] T015 `adapters/folder-workspace.ts` with `.env` reading; integration contract test
- [x] T016 [US4] `adapters/github-code-host.ts`; `test/integration/github-stand-in.ts`; the CodeHost suite on the adapter against the stand-in, with the token checks, `blocked`, a draft, the merge commit of a merged pull request, and a check list longer than one page (FR-019, CI-005, R7, R8, R9)
- [x] T017 `main.ts`: `serve --workspace`, `DATABASE_URL`, the reader `orchestrator`, the merge watcher, SIGINT and SIGTERM; `domain/command.ts` with tests
- [x] T018 [US5] `quatilo up` starts the Orchestrator as the components' user and stops it with the rest; `apps/cli` tests (FR-022)

## Phase 6: End to end and the example workspace

- [x] T019 [US1] [US2] [US3] [US4] `test/integration/runner-player.ts` and `orchestrator.e2e.test.ts`: the happy path through Studio's process and two local bare repositories, then each failure path of SC-002 (FR-024, FR-025, SC-001, SC-002)
- [x] T020 [US1] `examples/workspace`: listener, execution `implement`, skills `implement-plan` and `validate-change`, services `api` and `web`, `.gitignore` naming `.env`; `test/example-workspace.test.ts` (FR-023)

## Phase 7: Docs and evidence

- [x] T021 Docs: `docs/architecture/orchestrator.md` (no checks configured is a known state; ContentStore in the ports; the Facts port reads an artifact's facts), `docs/status/build.md`, `docs/status/releases.md`, `docs/product/workspace.md` (formats in Status), `docs/contributing/how-we-work.md` (the Orchestrator's tests), `apps/orchestrator/AGENTS.md`, `apps/studio/AGENTS.md` if needed, `AGENTS.md` (`quatilo up` starts the Orchestrator)
- [x] T022 Each critical invariant's test fails with its behavior removed (SC-003), recorded in the pull request
- [x] T023 Screenshots of the changed docs pages in the disposable browsers, reviewed (SC-005)
- [x] T024 Full `bun run check` with the development database, alone on it; converge; code review round (quatilo-review); pull request with the check's summary as a comment. Done in PR #49.

## Follow-ups from review

- [ ] T025 [follow-up] needs decision: say what `findOpen` does when the code host lists several open pull requests for the artifact's branch; the adapter takes the first, at specs/016-orchestrator/contracts/code-host.md, raised by claude-agent/sonnet (artifact review, round 2); hardening beyond the spec, since GitHub allows one open pull request per head and base
- [ ] T026 [follow-up] needs decision: refuse an `http://` `codeHost.apiUrl` outside the loopback, so the token never travels in clear, at specs/016-orchestrator/contracts/workspace.md, raised by claude-agent/sonnet (artifact review, round 2); the workspace is trusted, and the rule would need an exception for the tests' local stand-in
- [ ] T027 [follow-up] needs decision: refuse `.` and `..` as a GitHub owner or repository name, so a service cannot build an unexpected API path, at apps/orchestrator/src/domain/github.ts, raised by claude-agent/sonnet (code review, round 1); the workspace is trusted, so it is hardening
- [ ] T028 [follow-up] needs decision: keep one execution run's defect from stopping the Orchestrator's fact reader for every artifact, such as cancelling that run with the defect as its reason, at apps/orchestrator/src/app/handle-fact.ts, raised by claude-agent/sonnet (code review, round 2); the fact log stops a reader on a failing handler by design
- [x] T029 [follow-up] exception pending the maintainer's decision: high: hard links to environment files other than the root `.env` can expose their contents to a session, violating constitution principle VI at apps/runner/src/adapters/disk-run-folders.ts:202, found by openai/gpt-6.1-terra (code review of isolation, round 2) Resolved by spec 063: the workspace copy skips hard-link and symbolic-link aliases of environment files, with a contract test.
