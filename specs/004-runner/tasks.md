---

description: "Tasks for the first Runner (004)"
---

# Tasks: The First Runner

**Input**: Design documents from `specs/004-runner/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/cli.md, quickstart.md

**Tests**: Tests are required for real behavior and relevant failure paths. Use `bun test`; tests that need Docker, the image or the test credentials live under `apps/runner/test/integration/`. Fast tests run with `bun run test:fast`; the full suite with `bun run test`. `bun run check` is the final gate.

**Organization**: Tasks are grouped by user story. Phase 2 is the proof of concept (US1) and ends with a stop for Alan's approval.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: Which user story this task belongs to (US1 to US7)

## Path Conventions

- All code is in `apps/runner/` in the layout of `docs/architecture/code.md`; no package changes
- Fast tests in `apps/runner/test/`; integration and end-to-end tests in `apps/runner/test/integration/`, which need Docker, the pinned image and `RUNNER_TEST_AI_CREDENTIALS`
- Paid model requests stay within research R7: about 46 per full check, ceiling 60; no paid test is retried
- Tasks marked [P] that add a type to `apps/runner/src/ports.ts` make that one edit one at a time

---

## Phase 1: Setup

**Purpose**: The app's package, scripts and the integration prerequisites

- [x] T001 Update `apps/runner/package.json`: dependency `zod` `4.6.7` exact, devDependency `@types/bun` `1.4.5`, scripts `runner` (`bun src/main.ts`), `runner:image` and `runner:poc`; forward `runner`, `runner:image` and `runner:poc` from the root `package.json`; run `bun install` and commit `bun.lock`
- [x] T002 [P] Add `RUNNER_TEST_AI_CREDENTIALS=` to `.env.example` with a comment: the absolute path of the AI provider test credentials, outside the repository, never committed, needed by the full check (contracts/cli.md, Test environment)
- [x] T003 [P] Write `apps/runner/test/integration/setup.ts`: before the suite, check that Docker answers, the pinned image is present and `RUNNER_TEST_AI_CREDENTIALS` names an existing path, and throw a message naming what is missing, so no test is skipped; after the suite, list containers with label `quatilo.runner=1` and the test runs folder, kept under `.runner-test/` at the repository root (contracts/cli.md), and fail if anything remains (FR-043, FR-044, FR-047)
- [x] T004 [P] Write `apps/runner/test/fixtures/requests.ts`: builders for a valid step request, a configuration and a run id unique per test

---

## Phase 2: User Story 1 - Prove the official OpenCode image (Priority: P1) 🎯 First, then STOP

**Goal**: PoC-01 to PoC-12 pass on two paid models; the report settles the page's open items

**Independent Test**: `RUNNER_POC_REPEAT=20 bun run runner:poc`, then `bun run runner:poc` again (PoC-12)

- [x] T005 [US1] Explore the official OpenCode image with throwaway commands in the scratch folder, not in the repository: the serve command and port, where OpenCode keeps data and home, the default user, how it finds the project and `.opencode/` when the workspace is mounted at `/run/workspace`, and whether it runs with a read-only root and the tmpfs of data-model.md ContainerSpec. Pick the image version, record its digest, and make `runner:image` in `apps/runner/package.json` pull exactly that digest
- [x] T006 [P] [US1] Implement `apps/runner/src/domain/names.ts` (safe name, `runName`, container name) and `apps/runner/src/domain/config.ts` (strict `RunnerConfig` schema with the page's defaults and absolute paths, `validateConfig`), with fast tests in `apps/runner/test/domain/names.test.ts` and `apps/runner/test/domain/config.test.ts`
- [x] T007 [P] [US1] Implement `apps/runner/src/domain/container-spec.ts` (`containerSpec`: every field of data-model.md ContainerSpec, swap equal to memory, port on `127.0.0.1`), with fast tests in `apps/runner/test/domain/container-spec.test.ts` that check every mount mode and option against the page's folder layout and rules (CI-006)
- [x] T008 [P] [US1] Implement `apps/runner/src/domain/finished.ts` (`Snapshot`, `isFinished`: complete, main idle, no active session, nothing undelivered, no running job; research R4), with fast tests in `apps/runner/test/domain/finished.test.ts`: child active, undelivered report, running job, grandchild, incomplete snapshot (CI-002)
- [x] T009 [US1] Add the `Containers` and `AgentSession` types to `apps/runner/src/ports.ts` as outlined in plan.md, Ports
- [x] T010 [US1] Containers: `apps/runner/src/testing/containers.fake.ts`, `apps/runner/src/testing/containers.contract.ts` (missing image reported without pulling; start with the spec; options and mounts readable back; exited with code and OOM flag; stop; remove then list empty; list of a never-created name empty), `apps/runner/src/adapters/docker-containers.ts` (research R2), `apps/runner/test/containers.contract.test.ts` and `apps/runner/test/integration/containers.contract.test.ts`; the integration test inspects a real container's read-only root, dropped capabilities, no-new-privileges, limits, tmpfs, mount modes and loopback port (CI-004, CI-006)
- [x] T011 [US1] Write the test workspace `apps/runner/test/fixtures/workspace/`: `.opencode/opencode.json` naming the two test providers with credentials read from `/run/secrets/ai-providers` in the format under test; agents `child-a` (provider A model) and `child-b` (provider B model); skills `write-output`, `orchestrate` (start `child-a` and `child-b` at once, each runs `barrier.sh`, then write a summary), `probe`, `wait`, `link`, `eat-memory`, `ask` (a tool under an `ask` permission) and `question` (ask the person a question); and `scripts/` with `write-output.sh` (known files and `fields.json`), `probe.sh` (the access probes of PoC-04 written to `output/files/probe.json`), `barrier.sh` (marks itself started and waits up to 60 seconds for the other child's mark, printing whether both met), `wait.sh` (sleeps), `link.sh` (links to a file outside the run folder: under `output/files/`, as `output/fields.json`, and `output/files` itself as a link, each selected by an argument), `eat-memory.sh`; every instruction asks for one script run (research R7)
- [x] T012 [US1] AgentSession: `apps/runner/src/testing/agent-session.fake.ts` (scripted sessions, children, inbox, jobs, permission requests, failures), `apps/runner/src/testing/agent-session.contract.ts` (ready; create with model and context limit; send once and read arrival; snapshot until finished; children listed by parent; a permission request and a question refused, never granted; stop every session; read messages and usage, absent counts as `null`), `apps/runner/src/adapters/opencode-session.ts` (research R3), `apps/runner/test/agent-session.contract.test.ts` and `apps/runner/test/integration/agent-session.contract.test.ts` on a real container with the test workspace and paid models, three sessions at most (research R7)
- [x] T013 [US1] Write `apps/runner/test/integration/poc.proof.ts`, driving PoC-01 to PoC-10 through the two adapters with the test workspace, repeating PoC-07 `RUNNER_POC_REPEAT` times and printing each run's assistant steps and tokens; point `runner:poc` at it by path, so the full check never runs it. PoC-04 also checks that the engineer's process can read and delete everything the session wrote in the run folder, and that the session can read a credentials file of mode `0600`
- [x] T014 [US1] Run the proof: `RUNNER_POC_REPEAT=20 bun run runner:poc`, then `bun run runner:poc` (PoC-12). Write `specs/004-runner/poc-report.md`: for each PoC criterion, what ran, what was observed, automated or manual, what remains unverified; the image version and digest, OpenCode's version, the routes used, the credentials format, the end signal, how token counts appear, how permissions and questions are refused, the user and the file ownership found, what could not be checked on the other platform (macOS or Linux), the known gaps (open network, readable credentials) and the real tokens and requests against research R7's estimate. Then propose, in the same commit, the update of `docs/architecture/runner.md` (Not decided yet: the image, credentials, end signal, missing token counts), and update the Runner tests paragraph of `docs/contributing/how-we-work.md` with the credentials format, and research R3, R4, R6, R7 and data-model.md where the proof changed them (FR-041, FR-046)
- [x] T015 [US1] **STOP: Alan approves the proof's report.** Approved by Alan on 2026-12-05, on the condition that PoC-07 passes 20 of 20 on the final image, met on 2026-12-05 (poc-report.md). Commit, push the branch and ask for approval in the pull request; no task below starts before it. A failed criterion, or an answer the page does not allow, stops here too and goes back to the maintainer (FR-040). Once approved, update the "Agent execution" and "AI provider credentials" items of `docs/architecture/decisions.md` and "The final Runner image" in `docs/architecture/overview.md` to match the approved report, before T016 (FR-046)

**Checkpoint**: The proof is approved; the Containers and AgentSession adapters exist with their contract suites

---

## Phase 3: Foundational (Blocking Prerequisites)

**Purpose**: The remaining ports and domain decisions every story uses

**⚠️ CRITICAL**: Starts only after T015

- [x] T016 [P] Clock: type in `apps/runner/src/ports.ts`, `apps/runner/src/testing/clock.fake.ts` (time moves on `sleep`), `apps/runner/src/testing/clock.contract.ts` (`now` never goes back, `sleep` waits at least the time asked), `apps/runner/src/adapters/system-clock.ts`, `apps/runner/test/clock.contract.test.ts`, `apps/runner/test/integration/clock.contract.test.ts`
- [x] T017 [P] Ids: type, `apps/runner/src/testing/ids.fake.ts`, `apps/runner/src/testing/ids.contract.ts` (UUIDs, never repeated in a run), `apps/runner/src/adapters/uuid-ids.ts`, `apps/runner/test/ids.contract.test.ts`, `apps/runner/test/integration/ids.contract.test.ts`
- [x] T018 [P] RunEvents: `apps/runner/src/domain/events.ts` (research R11 builders, no credential field) with `apps/runner/test/domain/events.test.ts`; type, `apps/runner/src/testing/run-events.fake.ts`, `apps/runner/src/testing/run-events.contract.ts` (each event emitted once, in order, as one JSON line), `apps/runner/src/adapters/stdout-run-events.ts`, `apps/runner/test/run-events.contract.test.ts`, `apps/runner/test/integration/run-events.contract.test.ts`
- [x] T019 [P] ContentStore: type, `apps/runner/src/testing/content-store.fake.ts`, `apps/runner/src/testing/content-store.contract.ts` (written content reads back under its hash; writing the same content twice keeps one file; a missing hash is `missing`; a file whose content differs from its name is `mismatch`; a write interrupted before its rename leaves nothing under the name), `apps/runner/src/adapters/folder-content-store.ts` (contracts/cli.md, Content store layout), `apps/runner/test/content-store.contract.test.ts`, `apps/runner/test/integration/content-store.contract.test.ts` (FR-034, CI-007)
- [x] T020 [P] WorkSource: type, `apps/runner/src/testing/work-source.fake.ts`, `apps/runner/src/testing/work-source.contract.ts` (reads the step; an unreadable step is reported; writes the result once; refuses an existing result file; a failed write is reported), `apps/runner/src/adapters/local-work-source.ts`, `apps/runner/test/work-source.contract.test.ts`, `apps/runner/test/integration/work-source.contract.test.ts`
- [x] T021 RunFolders: type, `apps/runner/src/testing/run-folders.fake.ts`, `apps/runner/src/testing/run-folders.contract.ts` (create with the layout; a second create of an existing name fails and leaves the first folder intact; exists; output listed without following links, with a link under `output/files/`, an `output/fields.json` link and an `output/files` link each listed as `other`; an output file read without following links; remove only a folder this process created; with `n` places, `n` holders and one waiting; a released place is taken by the waiter; a cancel ends the wait; a place held by a process that is killed is free again), `apps/runner/src/adapters/disk-run-folders.ts` (research R5; the killed-holder case spawns a holder process in the integration test), `apps/runner/test/run-folders.contract.test.ts`, `apps/runner/test/integration/run-folders.contract.test.ts` (FR-035, CI-005)
- [x] T022 [P] Implement `apps/runner/src/domain/request.ts` (strict `StepRequest` schema and every rule of data-model.md StepRequest, `validateRequest` returning all problems), with fast tests in `apps/runner/test/domain/request.test.ts` for each rule, including paths equal ignoring case, `a` with `a/b.txt` and `A` with `a/b.txt`, and the timeout above the ceiling (FR-004)
- [x] T023 [P] Implement `apps/runner/src/domain/layout.ts` (`runLayout`), with fast tests in `apps/runner/test/domain/layout.test.ts` (subfolders, `input/input.json` with `null`, empty `output/files/`)
- [x] T024 [P] Implement `apps/runner/src/domain/observation.ts` and `apps/runner/src/domain/outcome.ts` (`decideOutcome`, the table and precedence of data-model.md Outcome), with fast tests in `apps/runner/test/domain/outcome.test.ts`: every row, `evidence: storeFailed` alone with everything else good giving `runner-failed`, `image: unknown` giving `container-failed`, every precedence pair and every field as `unknown` (FR-030, FR-031, CI-001, SC-003)
- [x] T025 [P] Implement `apps/runner/src/domain/output.ts` (`decideOutput`, `fields`), with fast tests in `apps/runner/test/domain/output.test.ts`, including `output/files` or `output/fields.json` not being a plain folder or file, and a non-file `fields.json` ignored, never read, when fields are not expected (FR-027, FR-028, CI-005)
- [x] T026 [P] Implement `apps/runner/src/domain/evidence.ts` and `apps/runner/src/domain/result.ts` (`sumUsage`, `evidenceDocument`, `buildResult`), with fast tests in `apps/runner/test/domain/evidence.test.ts` and `apps/runner/test/domain/result.test.ts`: usage `null` when any session lacks it or is unreadable, never zero; evidence lists unreadable sessions, `null` when none read; output only on `succeeded` (FR-026)
- [x] T027 Write `apps/runner/src/main.ts`: parse the arguments of contracts/cli.md, read and validate the configuration, check before `runStep` starts that the workspace and store folders exist, that `--out` does not exist, that the skill exists in the workspace and that the workspace holds `.opencode/.gitignore` (exit 2 otherwise; FR-003, FR-005), build the cancellation record from SIGINT and SIGTERM (research R9), compose the adapters and map the run's end to exit codes 0 to 3

**Checkpoint**: Every port has its adapter, fake and suites; `bun run architecture:check` passes

---

## Phase 4: User Story 2 - Run one artifact step from a file to a result (Priority: P1)

**Goal**: A valid request produces `succeeded` with files, fields, usage and evidence, and nothing left behind

**Independent Test**: `bun test apps/runner/test/app/run-step.test.ts` and the simple run of `apps/runner/test/integration/run-step.e2e.test.ts`

- [x] T028 [P] [US2] Fast tests in `apps/runner/test/app/validate.test.ts`: invalid request, existing run folder, existing container: no place taken, nothing created, no result, exit 2; a container check Docker does not answer is left to the start, which gives `container-failed` (FR-006)
- [x] T029 [P] [US2] Fast tests in `apps/runner/test/app/prepare.test.ts`: files written from the store at their paths, input written; `content-missing` and `content-mismatch` before any container (CI-007)
- [x] T030 [P] [US2] Fast tests in `apps/runner/test/app/run-step.test.ts`: the happy path with the fakes, each phase's event, result shape, files stored, empty output still `succeeded`, folder deleted, container listed absent, exit 0 (US2-1 to US2-7)
- [x] T031 [US2] Implement `apps/runner/src/app/run-step.ts` for one session: validate, take a place, prepare, start, send, wait until finished, collect evidence, remove and prove absence, collect output, write the result, delete the folder, release the place
- [x] T032 [US2] End-to-end in `apps/runner/test/integration/run-step.e2e.test.ts`: the simple run with `--keep` and `expectFields` (result, store, evidence, events, probe output from PoC-04, kept folder printed, no container), with no model call: an invalid request, invalid arguments and configuration, a missing workspace or store folder, an existing `--out`, a missing skill, a workspace without `.opencode/.gitignore` and an image-missing run, and one invalid argument through the root script `bun run runner`, checking its exit code and that standard output holds nothing but JSON events; the test removes the kept folder afterwards so the leak check stays empty

**Checkpoint**: One step runs end to end

---

## Phase 5: User Story 3 - Subagents (Priority: P2)

**Goal**: The run waits for every session; evidence and usage cover them

**Independent Test**: `bun test apps/runner/test/app/wait.test.ts` and the subagent run of the end-to-end tests

- [x] T033 [P] [US3] Fast tests in `apps/runner/test/app/wait.test.ts`: main idle with a child running, a report undelivered, a grandchild, an incomplete snapshot; finished only after two finished snapshots one second apart (US3-1 to US3-3, US3-6)
- [x] T034 [P] [US3] Fast tests in `apps/runner/test/app/run-step.test.ts`: a main session error with children running ends the wait, stops them, reads the evidence and gives `session-error`; a child ending in error with the main finishing gives `succeeded` and the child's error in the evidence; evidence and usage of three sessions; one unreadable child (US3-4, US3-5)
- [x] T035 [US3] Extend `apps/runner/src/app/run-step.ts`: poll snapshots of every descendant session, require two finished snapshots, read every session for the evidence
- [x] T036 [US3] End-to-end: the subagent run with the `orchestrate` skill on both test models: `succeeded`, three sessions with the right parents and models, both barriers met, usage the sum or `null`

---

## Phase 6: User Story 4 - Refuse invalid requests and report every failure (Priority: P2)

**Goal**: Exactly one diagnostic from the closed list for every failure

**Independent Test**: `bun test apps/runner/test/app/` and the failure runs of the end-to-end tests

- [x] T037 [P] [US4] Fast tests in `apps/runner/test/app/start.test.ts`: image missing, start failed, never ready, container exited, out of memory, Docker unavailable (FR-012, FR-015, FR-017)
- [x] T038 [P] [US4] Fast tests in `apps/runner/test/app/send.test.ts`: send fails with arrival unknown, arrived and not arrived: one, one and two sends, `prompt-unconfirmed` only for unknown (FR-018, CI-003, SC-005)
- [x] T039 [P] [US4] Fast tests in `apps/runner/test/app/remove.test.ts`: removal fails, listing returns the container, listing fails: `container-not-removed`, also after a timeout and a cancel (FR-029, CI-004, SC-006)
- [x] T040 [P] [US4] Fast tests in `apps/runner/test/app/run-step.test.ts`: main session error, unreachable past the grace (fake clock), output with a link, a store write failure for the output and for the evidence, a store read failure, an output listing or read failure and a folder write failure giving `runner-failed`, a result write failure giving exit 3 with the container and folder still removed (FR-011, FR-022, FR-032)
- [x] T041 [P] [US4] Fast tests in `apps/runner/test/app/wait.test.ts`: a permission request and a question are refused, never granted, and recorded as events (FR-023)
- [x] T042 [US4] Implement every failure path of T037 to T041 in `apps/runner/src/app/run-step.ts`
- [x] T043 [US4] End-to-end: the link run (`output-invalid`, nothing stored or returned from the target of the link under `output/files/`; the `fields.json` and `output/files` links are covered by the RunFolders contract), the memory run (`out-of-memory`), the container killed mid-run (`container-failed`) and the permission run (refusal event, run ends)

---

## Phase 7: User Story 5 - Stop by timeout or Ctrl-C (Priority: P3)

**Goal**: Every session stops, evidence read within the grace, container removed, result written

**Independent Test**: `bun test apps/runner/test/app/stop.test.ts` and the timeout and signal runs

- [x] T044 [P] [US5] Fast tests in `apps/runner/test/app/stop.test.ts` with the fake clock: timeout with running children, sessions that do not stop, the grace passing before the evidence is read, a cancel at every phase including the wait for a place, a second signal during the stop (US5-1 to US5-6, FR-021, FR-024, FR-025)
- [x] T045 [US5] Implement the stop in `apps/runner/src/app/run-step.ts`: stop every session, read within the stop grace, remove the container, discard the output
- [x] T046 [US5] Make `apps/runner/src/main.ts` keep handling after a second signal until the result is written, and make `apps/runner/src/adapters/docker-containers.ts` start each `docker` command in its own process group, so a terminal's Ctrl-C never kills a cleanup command (research R2)
- [x] T047 [US5] End-to-end: the timeout run and the termination signal run, each with two children running `wait.sh`: diagnostics `timeout` and `cancelled`, no output, result within the stop grace plus 15 seconds, nothing left; plus SIGINT sent twice to the command's process group during the stop, after which the container listing is still empty (SC-010, FR-025)

---

## Phase 8: User Story 6 - Several runs within a limit (Priority: P3)

**Goal**: No more runs than the limit at once; a dead command frees its place

**Independent Test**: `bun test apps/runner/test/app/place.test.ts` and the limit run

- [x] T048 [P] [US6] Fast tests in `apps/runner/test/app/place.test.ts`: a run waits for a place, its timeout and duration start when it has one, a cancel while waiting writes `interrupted` and starts nothing, subagents never take a place
- [x] T049 [US6] Implement taking and releasing the place in `apps/runner/src/app/run-step.ts`, released on every path
- [x] T050 [US6] End-to-end: three commands with a limit of two, each running `wait.sh` for a few seconds; listing the Runner's containers every half second never shows more than two, and all three results are written (SC-011)

---

## Phase 9: User Story 7 - Keep the run folder (Priority: P4)

**Goal**: `--keep` keeps the folder and prints its path; nothing else changes

**Independent Test**: `bun test apps/runner/test/app/run-step.test.ts` (keep cases) and the simple run

- [x] T051 [P] [US7] Fast tests in `apps/runner/test/app/run-step.test.ts`: with and without keep, for a succeeded and a failed run: same result, folder kept or deleted, `run.kept` event with the path
- [x] T052 [US7] Implement keep in `apps/runner/src/app/run-step.ts` and print the path on standard error in `apps/runner/src/main.ts`

---

## Phase 10: Polish & Cross-Cutting Concerns

- [x] T053 Add to `apps/runner/test/integration/run-step.e2e.test.ts` and `apps/runner/test/integration/agent-session.contract.test.ts` a summary, after each suite, of every run's assistant steps and tokens read from the evidence, with runs whose evidence is lost listed as uncounted, never as zero; fail when the counted total passes research R7's ceiling of 60 (SC-015)
- [x] T054 [P] Check that every acceptance scenario of US2 to US7 maps to a test in plan.md Acceptance Mapping, and that each test fails when its behavior is removed (SC-001)
- [x] T055 Run `bun run lint`, `bun run format:check`, `bun run typecheck` and `bun run architecture:check` and fix what they report
- [x] T056 Update `apps/runner/AGENTS.md`: what the Runner does now, the command, the test needs (Docker, the pinned image, `RUNNER_TEST_AI_CREDENTIALS`), the paid request budget and that no paid test is retried
- [x] T057 Update `docs/architecture/runner.md` Status (Built: the first Runner; Next and Later), and check `README.md`, `AGENTS.md`, `docs/contributing/how-we-work.md` and the `quatilo-verify` skill for anything this feature left outdated (FR-046)
- [x] T058 Run `bun run docs:check` and review screenshots of every changed page (SC-014)
- [x] T059 Prove CI-001 to CI-007 (manual, labeled): for each, make the scratch change named in plan.md Critical invariants, run the named test, record the failure, restore and record the pass
- [x] T060 Run the full `bun run check` with the development database, Docker, the image and the test credentials; record the summarized output and the paid request count for the pull request
- [x] T061 Run `/speckit.converge` and the code review of the `quatilo-review` skill before the pull request is marked ready

---

## Dependencies & Execution Order

- **Setup (Phase 1)**: no dependencies.
- **Proof (Phase 2, US1)**: after Setup; T005 first, then T006 to T009 in parallel, then T010, T011, T012, T013, T014. **T015 stops all later work until Alan approves.**
- **Foundational (Phase 3)**: after T015; T016 to T026 in parallel except T021 after T009; T027 after them.
- **US2 (Phase 4)**: after Foundational. **US3, US4, US5, US6, US7** each after US2, since they extend `run-step.ts`; their test tasks run in parallel, their implementation tasks one at a time on `run-step.ts`.
- **Polish (Phase 10)**: after the stories.

## Parallel Example: Phase 3

```text
T016 Clock   T017 Ids   T018 RunEvents   T019 ContentStore   T020 WorkSource
T022 request.ts   T023 layout.ts   T024 outcome.ts   T025 output.ts   T026 evidence.ts
```

## Implementation Strategy

1. Setup, then the proof (Phase 2), then stop for approval.
2. After approval: Foundational, then US2 as the first useful Runner (one step end to end).
3. Then US3 and US4, which make it trustworthy, then US5, US6 and US7.
4. Each story ends with its fast tests and its end-to-end run passing; the paid request total is checked at the end (T053).

---

## Evidence

### T053: the paid request count

Run on 2026-12-05: `RUNNER_TEST_AI_CREDENTIALS=… bun test ./apps/runner/test/integration/agent-session.contract.test.ts ./apps/runner/test/integration/run-step.e2e.test.ts`, 22 pass, 0 fail, in 195 seconds. Requests counted from the evidence: 3 in the AgentSession contract (2 and 1) and 28 in the end-to-end runs (simple 2, subagents 9, link 2, permission 1, timeout 4, signal 4, the three limit runs 2 each), 31 in all against the ceiling of 60. Uncounted, since their evidence is `null`: the memory run and the container killed mid-run.

### T059: critical invariants proven by mutation (manual)

Manual, run on 2026-12-05 on branch `004-runner`. For each invariant, the scratch change of plan.md Critical invariants was written into the source, the named test run with `bun test ./<test>`, the source copied back from a saved copy, `git diff -- <file>` checked empty, and the test run again. Paths are under `apps/runner/`.

| Invariant | Scratch change | Command | With the change | Restored |
| --------- | -------------- | ------- | --------------- | -------- |
| CI-001 | `src/domain/outcome.ts` `removalProven`: `removal === "unknown"` counts as gone | `bun test ./apps/runner/test/domain/outcome.test.ts` | 1 fail, 367 pass: `precedence > container-not-removed after a timeout and after a cancel`, `test/domain/outcome.test.ts:182`, expected `"container-not-removed"`, received `"timeout"` | `git diff` empty; 368 pass, 0 fail |
| CI-002 | `src/domain/finished.ts` `isFinished`: the `undelivered > 0` check dropped | `bun test ./apps/runner/test/domain/finished.test.ts ./apps/runner/test/app/wait.test.ts` | 2 fail, 15 pass: `isFinished > not while a report waits undelivered…`, `test/domain/finished.test.ts:72`, expected `false`, received `true`; `runStep: wait > a report not yet delivered…`, `test/app/wait.test.ts:13` called from `:39`, expected 6 snapshot calls, received 3 | `git diff` empty; 17 pass, 0 fail |
| CI-003 | `src/app/run-step.ts` `send`: resend when the first send's arrival is `unknown` | `bun test ./apps/runner/test/app/send.test.ts` | 1 fail, 4 pass: `arrival unknown: one send, lost with prompt-unconfirmed`, `test/app/send.test.ts:29`, expected 1 call, received 2 | `git diff` empty; 5 pass, 0 fail |
| CI-004 | `src/app/run-step.ts` removal: a failed listing counts as `gone` | `bun test ./apps/runner/test/app/remove.test.ts` | 1 fail, 4 pass: `a listing that fails gives container-not-removed`, `test/app/remove.test.ts:9` called from `:52`, expected `lost` with `container-not-removed`, received `succeeded` | `git diff` empty; 5 pass, 0 fail |
| CI-005 | `src/adapters/disk-run-folders.ts`: `stat` imported as `lstat`, so the listing follows links | `bun test ./apps/runner/test/integration/run-folders.contract.test.ts` | 4 fail, 9 pass: `lists the output without following links` (`src/testing/run-folders.contract.ts:171`), `output/fields.json as a link is listed as other` (`:189`), `output/files as a link is listed as other, and nothing behind it` (`:205`), `reads nothing through an output/files link` (`:242`, expected `"failed"`, received the 22 bytes of the link's target) | `git diff` empty; 13 pass, 0 fail |
| CI-006 | `src/domain/container-spec.ts`: the workspace mount `readOnly: false` | `bun test ./apps/runner/test/domain/container-spec.test.ts` | 1 fail, 3 pass: `mounts exactly the page's folder layout, read-only except the output`, `test/domain/container-spec.test.ts:33` | `git diff` empty; 4 pass, 0 fail |
| CI-007 | `src/adapters/folder-content-store.ts` `read`: the hash check skipped (`sha256(bytes) === hash \|\| true`) | `bun test ./apps/runner/test/integration/content-store.contract.test.ts` | 1 fail, 7 pass: `a file whose content differs from its name is a mismatch`, `src/testing/content-store.contract.ts:68` | `git diff` empty; 8 pass, 0 fail |

- CI-003's first run let the mutation pass: the test counted only the sends the fake server received, and the resend went to a server already unreachable. `test/app/send.test.ts` now also counts every call through the port, and the proof above is the run after that change.
- CI-005 and CI-007 ran their integration contract tests, which use Docker and the disk but no model. CI-001's per-field test still never gave `succeeded` under the change, because an unknown removal also fails the good-value check; the precedence test is the one that caught it.

---

- T060 full check, 2026-12-05, with the development database, Docker, the session image and the test credentials: every check passed; `test` 1257 pass, 0 fail, 76 files (209 s); paid requests 31 counted of a ceiling of 60, 2 runs uncounted (memory, killed); no Runner container or test folder left.
- Full check rerun after T069, 2026-12-05: every check passed; `test` 1263 pass, 0 fail, 76 files (237 s); paid requests 42 counted of a ceiling of 60, 2 runs uncounted (memory, killed); no Runner container or test folder left.

### T065, T070 to T073: review follow-ups, each test run on the unfixed code first

Run on 2026-12-05 on branch `004-runner`; paths are under `apps/runner/`.

- T070: `RUNNER_TEST_AI_CREDENTIALS=<an empty folder> bun test ./apps/runner/test/integration/run-step.e2e.test.ts -t "through the root script"` (no model call: the image is missing). Before: 0 pass, 1 fail, the run with relative paths exited 2 (refused under `apps/runner`) where 1 was expected. After: 1 pass, 17 filtered out, `image-missing` written, nothing left in Docker or on disk.
- T071: `bun test ./apps/runner/test/app/stop.test.ts`, test "the deadline passing while the second finished snapshot is read". Before: fail, exit code 0 (`succeeded`) where 1 was expected. After: pass, `timeout`, one stop, no output.
- T072: `bun test ./apps/runner/test/integration/docker-containers-timeout.test.ts`, with the docker command injectable but no time limit yet. Before: fail, "this test timed out after 5000ms" (every call hung). After: 1 pass in 0.40 s, the six calls answered `unknown`, `start-failed`, `unknown`, `unknown`, `failed`, `failed`, and the hanging commands' processes were killed.
- T073: `bun test ./apps/runner/test/app/stop.test.ts`, three tests. Before: a cancel during the session's creation still sent once (expected 0 sends, received 1); a cancel after a send proven not to arrive, and during the arrival check that proved it, still resent (expected 1 send, received 2 each). After: all pass, no further send, `cancelled`. The whole file went from 17 pass, 4 fail to 21 pass.
- T065: `bun test ./apps/runner/test/app/place.test.ts`, test "a container of the run's name made by another command during the wait". Before: fail, exit code 1 (a container started) where 2 was expected. After: 7 pass, refused with nothing started; `test/app/start.test.ts` now counts three listings instead of two.
- Full check after the review follow-up fixes (T065, T070–T073), 2026-12-05: every check passed; `test` 1280 pass, 0 fail, 78 files (239 s); paid requests 44 counted of a ceiling of 60, 2 runs uncounted (memory, killed); no Runner container or test folder left.

## Follow-ups from review

- [x] T062 [follow-up] needs decision: commands that share one runs folder with different `runsAtOnce` values disagree on the limit; record the limit in the runs folder or refuse a mismatch at research.md R5, raised by claude-agent/sonnet (artifact review, round 1); a new mechanism the spec does not ask for. Resolved by spec 005: `docs/architecture/runner.md` states that one runs folder belongs to one Runner configuration.
  - can wait: one command per runs folder is how the first Runner is used; the queue Runner, which runs every step from one configuration, decides where the limit lives
- [x] T063 [follow-up] needs decision: stop and remove the container in one `docker rm --force` call instead of `docker stop` then `docker rm --force` at research.md R2, raised by claude-agent/sonnet (artifact review, round 1); an optimization, not a defect
  - closed: the adapter already stops and removes the container with one `docker rm --force` (`docker-containers.ts` `remove`); research.md R2 now says so instead of naming a separate `docker stop`
- [x] T064 [follow-up] needs decision: verify the image's digest each time a run starts, not only when `runner:image` pulls it, at tasks.md T005, raised by claude-agent/sonnet (artifact review, round 1); hardening beyond the spec. Resolved by spec 005: the configuration refuses an image without a `@sha256:` digest, and every run starts that exact reference with `--pull never`.
  - can wait: the image is local, built by `runner:image` from the pinned digest and never pulled while a run starts (`--pull never`); the queue Runner, which runs unattended, adds the check at run start
- [x] T065 [follow-up] needs decision: re-check that the run folder and the container name are free after the wait for a place, not only before it, at plan.md Ports (RunFolders), raised by claude-agent/sonnet (artifact review, round 2); the exclusive create already refuses a taken folder
  - closed: once a place is held, `runStep` checks again that the run folder and the container name are free and exits 2 when either was taken during the wait (`test/app/place.test.ts`); research.md R5 records it; applied in 702237e
- [x] T066 [follow-up] needs decision: the 30-second default unreachable grace may be short for OpenCode's first start at spec.md FR-017, raised by claude-agent/sonnet (artifact review, round 2); the proof's report (T014) measures the start and may propose a default. Resolved by spec 005: `unreachableGraceSeconds` defaults to 60.
  - can wait: poc-report.md records no measured start time, so it neither confirms nor refutes 30 s; the end-to-end tests set 60 s, and the default is measured and fixed before the queue Runner runs unattended
- [x] T067 [follow-up] needs decision: OpenCode 2.4.5 still answers its V1 routes (such as `/session`) without the per-run password that now protects its V2 routes, so another local process could drive a session through them, at docs/architecture/runner.md "A password for each run", raised by claude-agent/sonnet (artifact review, round 2; updated after the proof and code review round 2); a new mechanism beyond the page
  - closed: the per-run password from the proof protects the OpenCode V2 routes the Runner uses; V2 still answers its V1 routes (such as `/session`) without it, which the queue Runner's isolation work covers
- [x] T068 [follow-up] needs decision: what the Runner does when it cannot delete the run folder after the result is written (report on standard error and an event, or a non-zero exit code) at data-model.md Observation, raised by claude-agent/sonnet (artifact review, round 2); the page has no outcome or exit code for it. Resolved by spec 005: the Runner records `run.folder-left` and reports the folder on standard error.
  - can wait: a folder left after the result is visible and harmless for a standalone command, and the next attempt uses a new name; the queue Runner, which cleans up unattended, decides its report

## Phase 11: Convergence

- [x] T069 Extend the AgentSession contract suite `apps/runner/src/testing/agent-session.contract.ts`, run on the fake by `apps/runner/test/agent-session.contract.test.ts` and on OpenCode by `apps/runner/test/integration/agent-session.contract.test.ts`, with the cases T012 names that it lacks: a child session found by its parent through `runSessions` and `snapshot`, such as with the `orchestrate` skill, and a permission request (`ask`) and a question (`question`), each listed in the snapshot's `pending` and refused by `refuse` without granting anything. Today no test in the full check runs the real adapter's question refusal; only `poc.proof.ts` does, and the full check never runs it. Keep the paid requests within research R7's ceiling of 60, and update R7's count if it changes, per T012, FR-043, FR-023 (partial)
  - Done 2026-12-05: the suite gains children found by their parent (`orchestrate`, two children with their agents and models, finished twice one second apart), a permission request (`ask`) and a question (`question`) refused with nothing pending after; the harness names the skills and models, and the fake scripts children and requests by skill. Real suite 7 pass, 14 paid requests (was 3); R7 updated to about 46 per full check.
- [x] T070 [follow-up] high: the root script `bun run runner` runs with `--cwd apps/runner`, so relative `--workspace`, `--config`, `--step`, `--store` and `--out` paths resolve under `apps/runner` instead of the engineer's directory (quickstart.md's example breaks); fix: make the root script `bun apps/runner/src/main.ts` and extend the root-command end-to-end case with valid relative paths reaching `image-missing`, at package.json:30 and apps/runner/src/main.ts:145, found by openai/gpt-6.1-sol (code review, round 2)
  - fixed: the root script is `bun apps/runner/src/main.ts`; the root-command end-to-end case runs with relative paths from the repository root to `image-missing`; fixed in 702237e
- [x] T071 [follow-up] high: a finished snapshot read while the timeout passes is accepted as `finished`, so a run can end `succeeded` after its deadline; fix: recheck `interrupted()` after reading the second snapshot and before accepting completion, with a fake-clock test, at apps/runner/src/app/run-step.ts:462, found by openai/gpt-6.1-sol (code review, round 2)
  - fixed: `waitFinished` checks `interrupted()` after the second finished snapshot and before accepting completion (`test/app/stop.test.ts`); fixed in 702237e
- [x] T072 [follow-up] high: a `docker` command that never exits (a stalled Docker daemon or virtual machine) blocks the Runner, so neither the timeout nor a cancel nor cleanup can proceed; fix: bound each docker subprocess with a timeout that returns the existing `unknown`/`failed` values, with a test for a command that does not exit, at apps/runner/src/adapters/docker-containers.ts:19, found by openai/gpt-6.1-sol (code review, round 2)
  - fixed: every docker command is killed with its process group after 60 s (120 s for `docker run`) and answers `unknown` or `failed` (`test/integration/docker-containers-timeout.test.ts`); research.md R2 records it; fixed in 702237e
- [x] T073 [follow-up] medium: a cancel that arrives while the main session is being created, or during the arrival check, still lets the instructions be sent (or resent), starting paid work after the cancel; fix: check `interrupted()` before the send and before a resend, with fake-based tests, at apps/runner/src/app/run-step.ts:402 and :430, found by openai/gpt-6.1-sol (code review, round 2); left as a follow-up because the round ended with in-scope high findings
  - fixed: `send` checks `interrupted()` after creating the session and before a resend (`test/app/stop.test.ts`); fixed in 702237e
