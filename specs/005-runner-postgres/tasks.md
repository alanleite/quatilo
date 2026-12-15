---

description: "Tasks for the Runner on PostgreSQL (005)"
---

# Tasks: The Runner on PostgreSQL

**Input**: Design documents from `specs/005-runner-postgres/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/cli.md, contracts/work-queue.md, quickstart.md

**Tests**: Tests are required for real behavior and failure paths. Fast tests run with `bun run test:fast`; tests that need PostgreSQL, Docker, the image or the test credentials live under `test/integration/` of their module. `bun run check` is the final gate.

**Organization**: Phase 2 fixes the review findings first, so each test is shown failing on today's code before anything else changes it. The contract changes (US3) and the image and providers (US4) come next because every later phase builds on them. The work queue (US2) precedes the Runner on PostgreSQL (US1), which uses it.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: Which user story this task belongs to (US1 to US6)

## Path Conventions

- Code follows `docs/architecture/code.md` in `packages/contracts`, `packages/work-queue` (new) and `apps/runner`
- Integration tests run one at a time against the shared development PostgreSQL (`bun run db:up`, `DATABASE_URL` from `.env.example`); each file recreates the `quatilo` schema
- Paid model requests stay within research R14: about 49 per full check, ceiling 60; no paid test is retried; queue tests that do not succeed set `attemptLimit: 1`, except the free image-missing run
- "Fails first" means: run the new test on the code before the change, record the failing output in the Notes section below, then change the code

---

## Phase 1: Setup

**Purpose**: The new package, the dependencies and the test prerequisites

- [x] T001 Create `packages/work-queue` with `package.json` (`@quatilo/work-queue`, exports `.` → `./src/index.ts` and `./testing` → `./src/testing/index.ts`, dependencies `@quatilo/contracts`, `postgres` `4.2.0` exact, devDependency `@types/bun` `1.4.5`), `tsconfig.json` as in `packages/fact-log`, and an empty `sql/schema.sql`; add `@quatilo/work-queue`, `@quatilo/fact-log` and `postgres` `4.2.0` to `apps/runner/package.json`; run `bun install` and commit `bun.lock` (plan Technical Context)
- [x] T002 [P] Add `packages/work-queue/sql/schema.sql` and `apps/runner/sql/schema.sql` to `schemaFiles` in `scripts/db-recreate.ts`, after the fact log's, and run `bun run db:recreate` (data-model.md)
- [x] T003 [P] After Phase 2: update `.env.example`: `RUNNER_TEST_AI_CREDENTIALS` names a folder with `opencode-go` and `openrouter`, each an API key; drop `claude-code` (contracts/cli.md, Test environment)
- [x] T004 [P] After Phase 2, since T007 and T009 run on today's test setup: update `apps/runner/test/integration/setup.ts`: require `opencode-go` and `openrouter` in the credentials folder, the image by its digest reference, and, for the PostgreSQL tests, a reachable `DATABASE_URL`; fail, never skip, naming what is missing (FR-035)

---

## Phase 2: The review findings, failing first (US6)

**Purpose**: Each finding of the code review gets its test on today's code before the fix (FR-034, research R13)

- [x] T005 [US6] Fails first: in `apps/runner/test/app/run-step.test.ts`, a fake AgentSession whose `ready` throws in the middle of a run; expect `runStep` to resolve with a written `failed` result with `runner-failed`, and the container and run folder gone. Today it rejects
- [x] T006 [US6] In `apps/runner/src/app/run-step.ts`, conclude a defect caught around `perform` as `runner-failed` after cleaning up, instead of rethrowing; in `apps/runner/src/main.ts`, catch any error left, write its reason to standard error and exit 3, so exit code 1 always means a written result (contracts/cli.md)
- [x] T007 [US6] Fails first: in `apps/runner/test/integration/run-step.e2e.test.ts`'s refused block, a `--workspace` under a folder whose name has a comma, with a valid skill; expect exit 2, no result and the reason on standard error. Today it writes `container-failed` and exits 1 (no model call)
- [x] T008 [US6] Refuse a comma in `--workspace` in `pathProblems` of `apps/runner/src/main.ts`; remove the comma checks from `apps/runner/src/domain/container-spec.ts` (the configuration already refuses commas in its folders) and treat a refused spec as a defect; update `test/domain/container-spec.test.ts`
- [x] T009 [US6] In `apps/runner/test/integration/run-step.e2e.test.ts` (around line 595), replace `if (usage !== null)` with `expect(usage).not.toBeNull()` and compare it with the evidence's usage; show it can fail with a scratch change that makes usage `null`, and record it
- [x] T010 [P] [US6] In `apps/runner/test/app/wait.test.ts`, a container the fake reports `missing` while the Runner waits for it, expecting `container-failed` (`run-step.ts:365`); in `apps/runner/test/app/run-step.test.ts`, a fake WorkSource whose result write answers that the result exists, expecting the command end `not-written` (exit 3, `run-step.ts:769`); show each fails with a scratch change to its branch, and record it
- [x] T011 [US6] Remove the dead code of research R13 item 5 that is not tied to fields or `claude-agent`: `neverCancelled`, the `safeNamePattern` re-export and `isSafeName` of `names.ts`, `EventType`, the `diagnostics` alias, `ContainerState`'s unread `exitCode`, the unreachable `end: "cancelled"` and `removal` branches of `outcome.ts`, and `export` on names used only in their own file; move tests that used them to the public names; `bun run lint`, `typecheck` and `test:fast` pass

---

## Phase 3: User Story 3 - A contract of instructions, a skill and files (Priority: P1)

**Goal**: The shared contracts carry no fields, `session.run` has two owners and the step request as payload, and the Runner's facts are registered

**Independent Test**: `bun test ./packages/contracts` and `bun run contracts:check` pass; a request with `expectFields` and a result with `fields` are refused

- [x] T012 [US3] Fails first in `packages/contracts/test/`: an event of a type with two owners validates with either producer and is refused with a third; then make every type declare `owners`, a non-empty list, in `src/domain/define.ts`, `envelope.ts` (producer one of the owners), `registry.ts` and `src/index.ts` (`EventTypeInfo.owners`); `plan.approved` lists `["studio"]` (FR-001, research R2)
- [x] T013 [US3] Fails first in `packages/contracts/test/`: a step request with `expectFields` and a result with `output.fields` are refused, and `request-invalid` goes with `failed`; then remove them from `src/domain/runner/step-request.ts` and `step-result.ts` and add `request-invalid` to `runDiagnostics` and `diagnosticOutcome` (FR-025)
- [x] T014 [US3] Remove fields from the Runner: `fieldsFile`, `readFields` and `fields()` of `apps/runner/src/domain/output.ts`, the fields reading of `src/app/run-step.ts`, `output/fields.json` from `listOutput` in `src/ports.ts` and `src/adapters/disk-run-folders.ts`, `expectFields` from fixtures and tests; a test shows a session's `output/fields.json` ignored and only `output/files/` returned (US3 scenario 3, FR-025)
- [x] T015 [US3] Change `packages/contracts/src/domain/types/session-run.ts`: owners `["studio", "orchestrator"]`, `requires: ["flowRun"]`, version 1's payload the strict object of data-model.md (session, artifacts, input), without refinements; tests for a valid payload, a payload with `runId`, and each owner (FR-001, research R3)
- [x] T016 [US3] Add `packages/contracts/src/domain/types/run-events.ts`: the fourteen run event fact types and `run.attempt-ended` of data-model.md, owner `["runner"]`, version 1, `requires: ["flowRun", "causedBy"]`, actor kind `component`, built with one helper; register them in `src/domain/production.ts`; tests validate one event of each (FR-015, FR-018, research R4)
- [x] T017 [US3] Run `bun run contracts:export`, commit the regenerated `packages/contracts/schemas/` (`session.run.v1.json` changed, fifteen new files), and check `bun run contracts:check` passes

**Checkpoint**: The contracts are final for this spec

---

## Phase 4: User Story 4 - The official image, OpenCode Go and OpenRouter (Priority: P1)

**Goal**: Sessions run on the official image by digest as the engineer's user, with both providers by API key, and nothing of Claude Code remains

**Independent Test**: The end-to-end run-step suite passes with the new image and credentials; the image has no `node` or `claude`

- [x] T018 [US4] Fails first in `apps/runner/test/domain/config.test.ts`: an image without `@sha256:` is refused, the unreachable grace defaults to 60, and `leaseSeconds` (120), `renewSeconds` (30; twice it must be below the lease, with a boundary test), `attemptLimit` (3) and `pollSeconds` (1) default and validate; then change `apps/runner/src/domain/config.ts` (FR-026, FR-031, FR-032, data-model.md Runner configuration)
- [x] T019 [US4] Fails first in `apps/runner/test/domain/container-spec.test.ts`: the spec runs as the given user and group ids, sets `HOME=/tmp/home` and has only `/tmp` as tmpfs; then change `apps/runner/src/domain/container-spec.ts` to take `user: { uid, gid }` as data, `apps/runner/src/adapters/docker-containers.ts` to pass `--user`, and `apps/runner/src/main.ts` to read the process's ids; the Containers contract suite checks the user Docker reports (FR-029, research R8)
- [x] T020 [US4] Delete `apps/runner/image/`; make `runner:image` in `apps/runner/package.json` pull `ghcr.io/anomalyco/opencode@sha256:43f16071bfdb76c734c30d9b93d56cbfd6702846f821ac28ada5d2dc386ba15a`; an integration test runs the image by digest and finds no `node` and no `claude` (SC-009, FR-026)
- [x] T021 [US4] Remove the `claude-agent` code: `connectClaudeAgent` and its call in `apps/runner/src/adapters/opencode-session.ts`, `claudeAgentModel` in `apps/runner/test/integration/opencode-container.ts`, and the `claude-agent` models in fast tests; delete `apps/runner/test/integration/poc.proof.ts` and the `runner:poc` scripts in `apps/runner/package.json` and the root `package.json` (FR-027, research R13)
- [x] T022 [US4] Test workspace `apps/runner/test/fixtures/workspace/.opencode/opencode.json`: add the `opencode-go` provider with `{file:/run/secrets/ai-providers/opencode-go}`; child agent A on `opencode-go/glm-5.3-flash` (research R9); the AgentSession contract on OpenCode (`apps/runner/test/integration/agent-session.contract.test.ts`) uses that model where it used `claude-agent` (FR-027, research R9)
- [x] T023 [US4] Update `apps/runner/test/integration/run-step.e2e.test.ts` for the new image and user: every run starts as the current user and its run folder is deleted; move the subagent run to the queue end-to-end test (T049); run the suite and record the paid count. The OpenCode Go model is the one research R9 records (research R14)

**Checkpoint**: `run-step` works on the official image with both providers

---

## Phase 5: User Story 2 - The work queue (Priority: P1)

**Goal**: `packages/work-queue` enqueues inside the requester's transaction, claims with a lease, renews, finishes only the current attempt and gives up at the limit

**Independent Test**: `bun test ./packages/work-queue` on the fake, and `bun test ./packages/work-queue/test/integration` on PostgreSQL

- [x] T024 [P] [US2] Write `packages/work-queue/AGENTS.md`: what the package is, its layout, the lock order (FR-013), how to run its tests, and that it belongs to no component (FR-014)
- [x] T025 [US2] Fast tests in `packages/work-queue/test/domain/items.test.ts`, then `src/domain/items.ts` and `src/domain/errors.ts`: enqueue validation with `validateEventForWrite`, kind `work`, producer among the owners, ids unique in the call; `WorkRefused` and its guard (FR-003, FR-004)
- [x] T026 [US2] Fast tests in `packages/work-queue/test/domain/lease.test.ts`, then `src/domain/lease.ts`: the claim of a waiting item; an expired item ended as `lease-expired`, counted, given up at the limit; renew and finish refused unless current with a valid lease; finish `succeeded` completes; every other outcome waits below the limit and gives up at it, counting the attempt that just failed, so the default limit gives exactly three attempts; `already` for an attempt ended `completed` or `failed`, checked first, also after a later attempt was claimed; refused for one ended `lease-expired`; the time left on the lease returned by claim and renew; each decision returns the `ItemChange` of contracts/work-queue.md (FR-006 to FR-011, CI-007)
- [x] T027 [US2] Declare `WorkStore<Tx>` in `packages/work-queue/src/ports.ts` and write its contract suite in `src/testing/work-store.contract.ts`: insert and duplicate, rollback leaves nothing, claim order, skip of claimed items with valid leases, expired items claimable, lock of one item, save, every attempt recorded with its claim time, lease, end and ending (FR-012), wake on commit only, `isConnectionLost` (FR-003 to FR-008, FR-012, CI-006)
- [x] T028 [US2] Implement the fake in `packages/work-queue/src/testing/work-store.fake.ts`, export both from `src/testing/index.ts`, and run the suite on it in `test/work-store.contract.test.ts`
- [x] T029 [US2] Fast tests with the fake in `packages/work-queue/test/app/`, then the use cases `src/app/enqueue.ts`, `claim.ts`, `renew.ts`, `finish.ts` and the public entry `src/index.ts`, as contracts/work-queue.md states (FR-003 to FR-012)
- [x] T030 [US2] Write `packages/work-queue/sql/schema.sql`: `work_items`, `work_attempts`, the claim index and the notify trigger of data-model.md
- [x] T031 [US2] Implement `postgresWorkStore(sql)` in `packages/work-queue/src/adapters/postgres-work-store.ts`: `for update skip locked` for the claim, `for update` for one item, the database's `clock_timestamp()` read in a statement after the lock is held, with a test that holds the item's lock until its lease ends and then expects the waiting renewal refused, `LISTEN quatilo_work`; run the suite on it in `test/integration/work-store.contract.test.ts` (research R1)
- [x] T032 [P] [US2] `packages/work-queue/test/integration/concurrency.test.ts`: 4 claimers on separate connections, 400 items, some attempts failed and some leases left to run out with a short lease; every item ends once, attempt numbers unique and increasing, no two attempts' valid leases overlap (SC-002, CI-001)
- [x] T033 [P] [US2] `packages/work-queue/test/integration/race.test.ts`: two connections; attempt 1's lease runs out, a new claim commits, then attempt 1's finish is refused; attempt 1's lease runs out and its finish comes before any claim, and is refused too; and, with a valid lease, a finish holding the item's lock while a claim runs, where the finish completes and the claim does not get the item (SC-003, CI-002)

**Checkpoint**: The queue is usable by any component

---

## Phase 6: User Story 1 - The Runner takes artifact sessions from the queue (Priority: P1)

**Goal**: `runner serve` claims, runs, keeps the lease, stores content and facts in PostgreSQL and finishes each attempt

**Independent Test**: `bun test ./apps/runner/test/integration/serve.e2e.test.ts`

- [x] T034 [US1] Fails first in `apps/runner/test/work-source.contract.test.ts` and `src/testing/work-source.contract.ts`: reshape the WorkSource contract suite to `next`, `renew` and `finish` (research R5); then change the port in `apps/runner/src/ports.ts`, the fake in `src/testing/work-source.fake.ts`, `src/adapters/local-work-source.ts` (reads `--step` once, always renews, writes `--out`, an existing file is `refused`), `src/app/run-step.ts` (finish in place of write) and `src/main.ts`; the local adapter passes the suite in `test/integration/work-source.contract.test.ts`
- [x] T035 [US1] Fast tests, then `apps/runner/src/domain/request.ts`: the step request from a claim's raw JSON, `{ runId: item id, attempt, ...payload }`, validated with the full schema and the configuration (FR-002, FR-024)
- [x] T036 [US1] Fast tests, then `apps/runner/src/domain/facts.ts`: a run event to its written fact with the envelope of data-model.md (producer `runner`, actor component `runner`, the item's `flowRun`, `causedBy` the item's id); `run.attempt-ended` for a result and for an expired attempt; every produced fact passes `validateEventForWrite` (FR-015, FR-016, FR-018)
- [x] T037 [US1] Add `run.refused`, `run.folder-left` and the `lease-lost` stopping reason to `apps/runner/src/domain/events.ts`; in `src/app/run-step.ts`, emit `run.folder-left` and write the reason to standard error when the run folder cannot be deleted, outcome unchanged, with a fast test (FR-033, T068)
- [x] T038 [US1] Fast tests, then `apps/runner/src/domain/lease.ts`: whether the lease is safe from the last lease end, the time and `renewSeconds` (research R6)
- [x] T039 [US1] Fails first in `apps/runner/test/app/serve.test.ts`, with the fakes and a fake clock, then `apps/runner/src/app/serve.ts`: claim only below `runsAtOnce`; build the request and refuse it with `request-invalid` and `run.refused` without starting anything; run `runStep`; the keeper renews every `renewSeconds` and cancels with `lease-lost` on a refused renewal or an unsafe lease, after which the conclusion does not call `finish`; a stop cancels every run, finishes each with its `interrupted` result and returns when all concluded, including a run on its item's last attempt, whose item is then given up; the keeper's deadline comes from the time left the work source reports plus the clock's reading just before the claim statement, also after a Runner idle longer than a lease (FR-007, FR-020, FR-022 to FR-024, CI-004, SC-005)
- [x] T040 [US1] In `apps/runner/src/app/run-step.ts`, end a run cancelled with `lease-lost` by emitting `run.stopping` with that reason, cleaning up and returning without `finish`; fast test in `test/app/stop.test.ts` (FR-023)
- [x] T041 [US1] Write `apps/runner/sql/schema.sql` (`quatilo.contents`) and add the mismatch case to `apps/runner/src/testing/content-store.contract.ts`, planted by a hook each implementation provides; implement `src/adapters/postgres-content-store.ts`; run the suite on the folder store and on PostgreSQL in `test/integration/content-store.contract.test.ts` (FR-017, CI-005, research R11)
- [x] T042 [US1] Implement `apps/runner/src/adapters/postgres-run-events.ts`, bound to one claimed item: each event becomes a fact with `facts.ts` and is written with `writeFacts` in its own transaction; a write that fails, or takes more than a fixed 5 seconds, goes to standard error and never throws or holds the run back; also echo the event to standard output; run the RunEvents suite on it in `test/integration/run-events.contract.test.ts` and test a failed write and a write blocked behind a held lock (FR-018)
- [x] T043 [US1] Implement `apps/runner/src/adapters/postgres-work-source.ts`: `next` claims with `claimWork` and writes the `run.attempt-ended` facts of expired attempts in the same transaction, then waits on `listen` or `pollSeconds`; `renew` with `renewWork`; `finish` with `finishWork` then `writeFacts` in one transaction, retrying a lost connection with the same attempt until the last lease end; run the WorkSource suite on it in `test/integration/work-source.contract.test.ts`, plus one `run.attempt-ended` with `completed` or `given-up` per ended item and nothing after a rollback, and a finish committed whose answer is lost and retried: `already`, records unchanged, exactly one `run.attempt-ended` (FR-005 to FR-016, CI-003, SC-004, US1 scenario 6)
- [x] T044 [US1] Fast tests, then the `serve` arguments in `apps/runner/src/domain/command.ts` (FR-021, contracts/cli.md)
- [x] T045 [US1] Wire `serve` in `apps/runner/src/main.ts`: validate the configuration, the workspace and `DATABASE_URL` (exit 2), one postgres.js pool shared by `postgresFactStore`, `postgresWorkStore` and the Runner's adapters, retry an unreachable database every `pollSeconds` doubling to 30 seconds with each failure on standard error, SIGINT and SIGTERM to the stop of `serve`, exit 0, 1 or 2 as contracts/cli.md states (FR-020 to FR-022, research R12)
- [x] T046 [US1] Add `"runner"` forwarding for `serve` where needed in the root `package.json`, and a test that `bun run runner serve` with an invalid configuration exits 2 having claimed nothing
- [x] T047 [US1] Write `apps/runner/test/integration/serve.e2e.test.ts`, which starts `src/main.ts serve` as a process and plays the requester with `enqueueWork`, `writeFacts` and a fact reader: (1) the orchestrated run with an OpenCode Go main model, child A on OpenCode Go and child B on OpenRouter, input files from the PostgreSQL content store: claimed within one second, `succeeded`, one `run.attempt-ended` with `completed`, files and evidence in the store, the run's facts in order, both providers in the evidence; (2) a rolled-back enqueue is never claimed (US1 scenarios 1 to 4, US4 scenario 2, SC-007)
- [x] T048 [US1] Extend `serve.e2e.test.ts`: (3) the same skill with a credentials folder without `opencode-go`, `attemptLimit: 1`: not succeeded, given up (FR-028); (4) an image digest absent from the machine, the default limit: three attempts `image-missing`, given up, nothing pulled (US2 scenario 8); (5) SIGTERM while the session waits: exit 0, the attempt `failed` with `cancelled`, the item waiting (US1 scenario 7); (6) a `session.run` whose skill is missing from the workspace, `attemptLimit: 1`: `request-invalid` and `run.refused`, nothing started (US3 scenario 4); after each, no container and no run folder left; record the paid count (research R14)
- [x] T049 [US1] Move the run-step subagent run's assertions (three sessions, parents, models, both barriers) into case (1) of `serve.e2e.test.ts`, and remove it from `run-step.e2e.test.ts` (research R14)

**Checkpoint**: The Runner works through the queue end to end

---

## Phase 7: User Story 5 - The Runner on Linux (Priority: P2)

**Goal**: Files the session writes are deletable and mode-600 credentials readable, proven on Linux

**Independent Test**: `run-as-user.test.ts` passes on the Mac and on a Linux server

- [x] T050 [US5] Write `apps/runner/test/integration/run-as-user.test.ts`: start the real container with the Docker adapter and the Runner's spec as the current user, with a dummy `opencode-go` file of mode 600 in a test credentials folder; check that OpenCode answers as that user with `HOME` in tmpfs; through `docker exec`, write nested files and folders under `/run/output/files` and read the credentials file; remove the container, then delete the run folder with the RunFolders adapter and expect nothing left (FR-029, research R10); it runs in the full check on macOS
- [x] T051 [US5] Run `run-as-user.test.ts` on a Linux server (Bun installed for the maintainer's user, the image pulled by digest, the repository copied to a scratch folder) and record the command, the output, the ids and the Docker version in `specs/005-runner-postgres/linux-proof.md`; if the maintainer chose the fallback of research R10, replay the adapter's arguments over SSH instead and say so in the file (SC-008). **Needs the maintainer's choice before it starts**

---

## Phase 8: Polish and cross-cutting concerns

- [x] T052 Rebase on `main` once docs PR 913 has merged (`bun run feature:sync`), so `docs/architecture/status.md` exists
- [x] T053 [P] Update `docs/architecture/runner.md` as a design page with no status: the image by digest and the user, the `serve` command and its exit codes, the configuration's new fields and defaults, `request-invalid`, the WorkSource port's three functions, the closed items of "Not decided yet" (Linux, the session work item), one Runner configuration per runs folder (T062), and the cost of retries (FR-010, FR-030, FR-037)
- [x] T054 [P] Update `docs/architecture/communication.md` and `docs/architecture/overview.md`: a work type may have several owners; `session.run` is Studio's and the Orchestrator's; only a succeeded attempt completes an item and every failure counts toward the limit, with the cost; the attempt fact; the lock order; remove the open item of the session work item (FR-037)
- [x] T055 [P] Update the Repository item of `docs/architecture/decisions.md` with `packages/work-queue`, and `docs/architecture/status.md` with what spec 005 built (FR-037)
- [x] T056 [P] Update `docs/contributing/how-we-work.md` (test credentials `opencode-go` and `openrouter`, the paid count and ceiling, no Claude Code), `AGENTS.md`, `apps/runner/AGENTS.md` (`serve`, the image, the credentials, the PostgreSQL tests) and `packages/contracts/AGENTS.md` if it names `owner` (FR-037)
- [x] T057 Run `bun run docs:check` and review screenshots of every changed page (SC-011)
- [x] T058 Prove each critical invariant CI-001 to CI-007 with the scratch change of plan.md, recording the failing output in the Notes below and restoring the code
- [x] T059 Check SC-010 with `git grep` for `expectFields`, `fields.json`, `claude-code` and `claude-agent` outside `specs/`, where only the refusal and ignored-file tests of T013 and T014 may name the first two
- [x] T060 Run the full `bun run check` with the development database, Docker, the image and the test credentials; record the summarized output and the paid request count for the pull request
- [x] T061 Run `/speckit.converge` and the code review of the `quatilo-review` skill before the pull request is marked ready

---

## Dependencies & Execution Order

- Phase 1 first, except T003 and T004, which wait until Phase 2 is done. Phase 2 next, on today's code and test setup, so each finding's test fails before the code changes.
- Phase 3 (contracts) blocks Phases 5 and 6. Phase 4 (image and providers) blocks every end-to-end task (T023, T047 to T049) and T050.
- Phase 5 (the queue) blocks T043 and the end-to-end tasks of Phase 6.
- In Phase 6, T034 to T040 need only fakes; T041 to T043 need PostgreSQL; T045 to T049 need everything.
- Phase 7 needs T019 and T020; T051 waits for the maintainer's choice of research R10.
- Phase 8 starts with T052, after docs PR 913 merges.

## Parallel Opportunities

- T002, T003 and T004; T010 with T009; T024 with T025.
- In Phase 5, T032 and T033 once T031 passes.
- In Phase 6, T035, T036 and T038 touch different domain files and can be written together; the three PostgreSQL adapters (T041 to T043) touch different files, but integration runs stay one at a time on the shared database.
- T053 to T056 touch different pages.

## Implementation Strategy

1. Fix the review findings while their tests can still fail on today's code.
2. Settle the contracts, then the image and providers, and run the existing end-to-end suite on them: `run-step` is then complete for this spec.
3. Build the queue with its fake first, then its PostgreSQL adapter and the concurrency proofs.
4. Build `serve` on fakes, then its adapters, then the end-to-end test: the MVP is US1 on top of US2, US3 and US4.
5. Prove Linux, write the docs after PR 913, prove the invariants, run the full check, converge and review.

## Phase 9: Convergence

Converge on the code, 2026-12-07. It found one gap in the code. T052 to T057 and T060 are still open and wait for docs PR 913 (#29).

- [x] T062 [US1] FR-021 is partial. `runner serve` waits for PostgreSQL and tries again when the database does not answer at start (`apps/runner/src/main.ts`), but no test shows it. Add a case with no model call to `apps/runner/test/integration/serve.e2e.test.ts`: `DATABASE_URL` names a port where nothing listens, the reason appears on standard error, the process keeps running, and SIGTERM ends it with exit code 0

## Follow-ups from review

- [ ] T063 [follow-up] needs decision: attempt timestamps go through `Date` and keep only millisecond precision, while the database's clock has microseconds; this is harmless for leases of seconds, at packages/work-queue/src/adapters/postgres-work-store.ts (`save`); raised by claude-agent/sonnet (code review, round 1). It is out of scope because it is a precision change that no requirement asks for
- [x] T064 high, approved by the lead on 2026-12-07 for this pull request: `emit` waits for its fact transaction with no bound of its own. The transaction-local `statement_timeout` and `lock_timeout` do not cover waiting for a pool connection or for an answer on a stalled connection, so a write that hangs while PostgreSQL is unreachable can delay `run.stopping` and the removal of the container after a lost lease (FR-023, T042). Found at apps/runner/src/adapters/postgres-run-events.ts:37 by openai/gpt-6.1-sol (code review, round 2). The fix keeps the SQL timeouts and adds a wall-clock bound of `timeoutMs` around each emission, so a timed-out write does not hold back the writes after it; a test uses a transaction that never settles

## Notes

Evidence recorded by the tasks above, such as failing-first output and the paid counts.

### Plan approval

- The maintainer pre-approved the plan on 2026-12-07, through the lead of this work, before `/speckit.implement`, on the condition that nothing raised by the plan or the review changed his answers or the Runner page's design.

### Failing first, Phase 2 (2026-12-07)

- T005: `bun test apps/runner/test/app/run-step.test.ts -t "defect inside"` gave 0 pass and 1 fail on the old code: `error: a defect` was rethrown from `runStep`. After T006 it passes.
- T007: `bun test apps/runner/test/integration/run-step.e2e.test.ts -t "with a comma starts nothing"` gave 0 pass and 1 fail on the old code. It expected exit code 2 and got 1, with `container-failed` written. It makes no model call. After T008 it passes.
- T009: the assertion is now `expect(usage).not.toBeNull()` followed by a comparison with the evidence's usage, so a null usage fails it. The paid simple run passed with it on 2026-12-07.
- T010: a scratch change turned `missing` into `null` in the wait and changed the message for an existing result. With it, `bun test apps/runner/test/app/wait.test.ts apps/runner/test/app/run-step.test.ts -t "review finding 4"` gave 0 pass and 2 fail. After the code was restored, both pass.

### Critical invariants, T058 (2026-12-07)

Each row breaks the behavior with a scratch change, runs the test and restores the file with `git checkout`.

| Invariant | Scratch change | Test | Result while broken |
| --------- | -------------- | ---- | ------------------- |
| CI-001 | The claim without `for update skip locked` | `packages/work-queue/test/integration/concurrency.test.ts` | 0 pass, 1 fail: two claims held the same attempt |
| CI-002 | `holds()` without the attempt comparison | `packages/work-queue/test/integration/race.test.ts`, `packages/work-queue/test/domain` | 4 pass, 1 fail; 19 pass, 2 fail |
| CI-003 | The finish commits without its `run.attempt-ended` fact | `apps/runner/test/integration/work-source.contract.test.ts` | 9 pass, 4 fail |
| CI-004 | `conclude` calls `finish` after a lost lease | `apps/runner/test/app/stop.test.ts`, `apps/runner/test/app/serve.test.ts` | 29 pass, 3 fail |
| CI-005 | The PostgreSQL content store skips the hash check | `apps/runner/test/integration/content-store.contract.test.ts` | 13 pass, 1 fail |
| CI-006 | The insert runs outside the caller's transaction | `packages/work-queue/test/integration/work-store.contract.test.ts` | 4 pass, 5 fail |
| CI-007 | Every finish completes the item | `packages/work-queue/test` | 41 pass, 9 fail |

The first try at CI-001 replaced the words in the adapter's header comment instead of in the SQL, and the test still passed. The concurrency test now also checks that no claim received the same attempt twice. With the SQL broken, the test fails as the table shows.

### Runs on the test models so far (2026-12-07)

These used a test credentials folder holding the real `openrouter` key and a dummy `opencode-go`, because the real OpenCode Go key is not on this machine.

- `run-step.e2e.test.ts`, every run except the timeout, termination and limit runs, which were not re-run after the image change: all passed. The simple, link and permission runs made 5 paid requests; the memory and killed runs were uncounted.
- `serve.e2e.test.ts`: the four runs with no model call, the SIGTERM run (1 paid request) and the run without the `opencode-go` key (1 paid request, given up with `attemptLimit: 1`) all passed.
- With the real OpenCode Go key, added by Alan on 2026-12-07, the orchestrated run through the queue passed with `opencode-go/glm-5.3-flash`. It made 9 paid requests, and both barriers were met. Research R9 records why `hy4-flash` was dropped.
- T062: with a scratch change that exits 2 when PostgreSQL does not answer, the new test gave 0 pass and 1 fail. With the code restored, it passes.

### Full check before the docs (2026-12-07)

This run had the development database up, `DATABASE_URL` from `.env.example`, Docker and the image by digest, and `RUNNER_TEST_AI_CREDENTIALS` holding `opencode-go` and `openrouter`. `bun run check` exited 0, with every step passing: lint, format, typecheck, architecture, markdown, contracts, test, docs, skills and pstack. `test` gave 1405 pass and 0 fail across 91 files, in 258 s. Paid requests: 46 counted against a ceiling of 60, plus 2 runs uncounted (memory and killed). The suites counted 13 for serve e2e, 19 for run-step e2e and 14 for the AgentSession contract. T060 runs the check again after the docs.

### Code review, round 1 (2026-12-07)

| Reviewer | Model | Session | Started | Finished | Findings |
| -------- | ----- | ------- | ------- | -------- | -------- |
| 1 | openai/gpt-6.1-sol | ses_dadaf2e39ffeDIiZAk2yhp6ZMN | 21:02:40Z | 21:05:15Z | 2 high, 1 medium, 1 low |
| 2 | claude-agent/sonnet | ses_dadaeff70ffe3vuMocNs3wz2yf | 21:02:53Z | 21:05:46Z | 1 low, 3 out of scope; it says it read only the queue and Runner source |

| ID | Scope | Severity | Finding | Decision |
| -- | ----- | -------- | ------- | -------- |
| C1 | in scope | high | A run event write that timed out kept its transaction and connection, so a held fact write lock could fill the pool (`postgres-run-events.ts`) | Fixed. Each write sets a transaction-local `statement_timeout` and `lock_timeout`, so PostgreSQL ends it. The test now holds the lock across six emissions and checks that the pool still answers and that no backend waits on a lock. It fails on the old code. |
| C2 | in scope | high | A refused request skipped the lease keeper, so a slow `run.refused` could outlive a short lease and leave `request-invalid` unrecorded (`serve.ts`) | Fixed. The keeper starts at the claim and runs through validation and refusal; a refusal whose lease was lost records nothing. Two fake-clock tests were added, and one fails on the old code. |
| C3 | in scope | medium | A malformed `DATABASE_URL` exited 1, where contracts/cli.md says 2 (`main.ts`); found by both reviewers | Fixed. The URL is checked as `postgres:` or `postgresql:` with a host before the client is built. An e2e case with no model call checks exit 2. |
| C4 | in scope | low | contracts/work-queue.md disagreed with the code on `insert`, `enqueueWork` and when the clock is read | Fixed, as a mechanical correction of the contract. |
| C5 | in scope | low | A `finish` retry slept on the wake-up that a waiting `next` uses (`postgres-work-source.ts`) | Fixed. The retry sleeps on the clock. |
| C6 | out of scope | | Attempt timestamps have millisecond precision | Needs decision: T063 |
| C7 | out of scope | | `quatilo.contents` has no size cap | Rejected: the spec's Out of Scope already excludes it |

Verdict: in-scope high findings were fixed, so round 2 runs with new reviewer sessions.

### Code review, round 2 (2026-12-07)

| Reviewer | Model | Session | Started | Finished | Findings |
| -------- | ----- | ------- | ------- | -------- | -------- |
| 1 | openai/gpt-6.1-sol | ses_dadaa82b4ffeK1g4hQrXyjh4Xi | 21:07:46Z | 21:08:35Z | 1 high, 1 low |
| 2 | claude-agent/sonnet | ses_dadaa5372ffe85JR0llj9YuplA | 21:07:58Z | 21:09:33Z | No findings; it says it read the work-queue core and the Runner's PostgreSQL work source, not every changed file |

| ID | Scope | Severity | Finding | Decision |
| -- | ----- | -------- | ------- | -------- |
| D1 | in scope | high | A run event write has no wall-clock bound, so a stalled connection can delay cleanup after a lost lease | Follow-up T064. The lead then approved fixing it in this pull request; see below |
| D2 | in scope | low | contracts/work-queue.md said every refused enqueue leaves the transaction unable to commit | Fixed, as a mechanical correction of the contract |

Verdict: continue with follow-ups. T064 is listed in the pull request under "Follow-ups from review".

### Full check after code review round 1 (2026-12-07)

This ran at 23df70b, with the same setup as the first full check. `bun run check` exited 0, and every step passed. `test` gave 1409 pass and 0 fail across 91 files, in 258 s. Paid requests: 46 counted against a ceiling of 60, plus 2 runs uncounted (memory and killed). The commit after it, 587d579, changed only spec text.

### T064, fixed after round 2 (2026-12-07)

The lead approved the fix. Each emission is now raced against a wall-clock bound of `timeoutMs`, and the transaction-local `statement_timeout` and `lock_timeout` stay, so a write that times out does not hold back the events after it.

- **Fails first:** `bun test apps/runner/test/integration/run-events.contract.test.ts -t "never ends"` uses a fact store whose transaction never settles. On the old code it gave 0 pass and 1 fail, timed out after 10000 ms. After the fix it passes: three emissions return within their bound, each reported.
- **Both bounds are needed:** with only the SQL timeouts removed, the held-lock test failed (0 pass, 1 fail). With the code as it is, it passes.
- **Re-run:** `run-events.contract.test.ts` gave 8 pass and 0 fail, and `bun run check:fast` passed. `serve.e2e.test.ts` gave 10 pass and 0 fail, with 12 paid requests and none uncounted. This change was not reviewed by a model round. T060 runs the full check again before the pull request.

### Final full check, T060 (2026-12-07)

This ran at 09207a4, after the docs, on `main` 2127910. It had the development database up, `DATABASE_URL` from `.env.example`, Docker and the image by digest, and `RUNNER_TEST_AI_CREDENTIALS` holding `opencode-go` and `openrouter`. `bun run check` exited 0, and every step passed: lint, format, typecheck, architecture, markdown, contracts, test, docs, skills and pstack. `test` gave 1410 pass and 0 fail across 91 files, in 258 s. Paid requests: 44 counted against a ceiling of 60, plus 2 runs uncounted (memory and killed). The suites counted 11 for serve e2e, 19 for run-step e2e and 14 for the AgentSession contract. No Runner container and no test folder were left.
