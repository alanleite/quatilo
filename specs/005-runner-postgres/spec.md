# Feature Specification: The Runner on PostgreSQL

**Feature Directory**: `specs/005-runner-postgres`

**Created**: 2026-12-07

**Status**: Implemented

**Input**: User description (translated from Portuguese): "Spec 005 of Quatilo: the Runner on PostgreSQL, for the Pilot. The scope is what docs/architecture/runner.md 'Next' lists (approved by Alan, merged in PR #28): PostgreSQL adapters for WorkSource (the work queue with lease, keep-alive, attempt check, per communication.md), ContentStore (content by hash) and RunEvents (facts), keeping the local adapters for development and tests; the session work item (owner and payload); the contract without fields (remove expectFields, fields, output/fields.json); the session image = OpenCode's official image pinned by digest, without Claude Code and Node; OpenCode Go and OpenRouter by API key (prove the key reaches the opencode-go provider in our container); test credentials and How we work without Claude Code; the open items of 'Not decided yet' (run's file ownership and credentials mode on Linux). Network isolation is NOT in scope (Foundation). Input: the paused draft of spec 003 (work queue, local branch 003-work-queue, commit 0b74b5f): reuse what still holds. Also the follow-ups T062, T064, T066, T068 of specs/004 marked for the queue Runner. A review of the current Runner code found: 1) an exception in main leaves no result.json and exits 1 instead of the documented code; 2) a comma in --workspace becomes a failed run instead of exit 2; 3) an end-to-end test with `if (usage)` that never fails; 4) two failure paths without tests; 5) about 60 lines of dead code."

## Clarifications

### Session 2026-12-07

Answered by Alan through the lead of this work.

- Q: Who owns the session work item, and what is its payload? → A: One work type, `session.run`, with two owners, Studio and the Orchestrator; `packages/contracts` accepts a list of owners for a type where needed. Its payload is the step request without `runId` and `attempt`: the Runner uses the work item's id as the run id and the queue's attempt number as the attempt.
- Q: Which run outcomes complete the item, and which fail the attempt so the item goes back to the queue? → A: Only `succeeded` completes the item. Every other outcome fails the attempt and returns the item to the queue, up to the attempt limit, after which the item is given up. A paid failure such as a timeout may therefore run, and cost, up to the attempt limit times.
- Q: Do the five findings of the code review of the current Runner enter this spec? → A: Yes, each with a test that fails on today's code.
- Q: Where do the work queue and the PostgreSQL content store live? → A: The queue in a new shared package, `packages/work-queue`, since Studio and the Orchestrator enqueue through it, with the amendment to the Repository item of docs/architecture/decisions.md in the same pull request; the content store's SQL and adapter in `apps/runner` until Studio needs to read content.
- Q: How does the requester learn how an item ended? → A: Through a fact owned by the Runner, written in the transaction that completes or gives up the item, read by the requester's fact reader; nothing is read back from the item's row.
- Q: Which run events become facts? → A: Every event the Runner emits, each a fact type owned by the Runner, version 1, citing the work item.
- Q: What happens when a run event cannot be written as a fact? → A: The run goes on and the Runner reports it on standard error; only the facts written with the queue's changes are required, and they are retried while the lease holds.
- Q: What happens to a claimed item whose request the Runner refuses, such as a skill missing from its workspace or a timeout above its ceiling? → A: A new diagnostic, `request-invalid`, outcome `failed`, ends the attempt without running anything, and the problems are in a run event fact. Like every failure, the attempt returns the item to the queue up to the attempt limit.
- Q: What is the default attempt limit? → A: 3, configurable, counting attempts whose lease ran out.
- Q: Is the lease 2 minutes, renewed about every 30 seconds, with the Runner stopping a run whose lease it cannot keep, and is everything else of "Runners" in docs/architecture/communication.md left to the Foundation? → A: Yes.
- Q: Are items and attempts kept forever but not protected from changes by triggers, since the facts already record every end? → A: Yes.
- Q: Does the Runner process take its configuration and workspace as arguments and the database from `DATABASE_URL`, and wait for PostgreSQL when it is unreachable at start? → A: Yes.
- Q: Is the demonstration only the end-to-end test through the queue, with no command to enqueue items by hand? → A: Yes.
- Q: How is the session image pinned? → A: There is no Dockerfile any more: the configuration names OpenCode's official image by digest and refuses an image without one, and the repository command pulls exactly that digest. This closes spec 004's T064.
- Q: How does Linux get deletable files and readable mode-600 credentials? → A: The container always runs as the engineer's user and group ids, on macOS too, proven once on a Linux machine with the evidence recorded in the feature folder; the full check stays on macOS.
- Q: How do the paid end-to-end tests split between the two providers? → A: The share that used Claude Code moves to OpenCode Go, OpenRouter keeps its share, at least one run uses both, and the ceiling of 60 paid requests per full check stays.
- Q: Is anything under `output/` other than `output/files/`, such as an old `output/fields.json`, ignored rather than failing the run? → A: Ignored.
- Q: Where does the limit on runs at the same time live when several Runner commands share a runs folder (spec 004, T062)? → A: Nowhere new; the docs state one Runner configuration per runs folder.
- Q: What is the default unreachable grace (spec 004, T066)? → A: 60 seconds, the value the end-to-end tests already use.
- Q: What does the Runner do when it cannot delete a run folder after the result (spec 004, T068)? → A: It reports it on standard error and as a run event fact; the outcome does not change and the process keeps taking work.
- Q: Which follow-ups of spec 002 enter this spec? → A: T064, as the lock order of FR-013; T048 only if the queue adds a lock by key; T046 and T050 stay open.

## Amendment

### 2026-12-07, after the merge

Decided by Alan: a work item whose request the Runner refuses with `request-invalid` is given up after that single attempt; every other outcome that is not `succeeded` keeps returning the item to the queue up to the attempt limit, as Q2 answered. This replaces, for `request-invalid` only, the last sentence of the clarification on refused requests, FR-010's return to the queue, and the out-of-scope item "a failure that skips the remaining attempts". The Runner's domain decides which diagnostics are retried, and the work queue gives an item up at once when its taker finishes an attempt with a failure it does not retry; built in branch `915-request-invalid-gives-up`.

## User Scenarios & Testing *(mandatory)*

Every acceptance scenario MUST have an observable outcome verifiable by a deterministic test or script. Quatilo development specs do not require production metrics.

The people in these stories are **engineers** (docs/product/people.md) building Quatilo: those who build Studio or the Orchestrator and ask the Runner for sessions, and those who run the Runner on a machine. Every behavior in this spec belongs to the **Runner** (docs/product/components.md), except enqueueing, which the requesters, Studio and the Orchestrator, use through the shared work queue this spec builds for them; no requester is built here, so the tests play the requester. The design every requirement implements is docs/architecture/runner.md, called "the page" below, with docs/architecture/communication.md for the queue; where the page and this spec seem to differ, the page wins until the maintainer decides.

The spec 004 Runner (`run-step`, local files) stays for development and tests, minus the fields of the contract and the Claude Code image. This spec adds the Runner as a process that takes its step requests from PostgreSQL.

### User Story 1 - The Runner takes artifact sessions from the work queue (Priority: P1)

A requester, played by a test, stores the input files in the PostgreSQL content store and enqueues a `session.run` work item in its own transaction. The Runner, already running as a process, is woken, claims the item with a lease, renews the lease while the run lasts, runs the session exactly as `run-step` does, stores the new files and the evidence in PostgreSQL by hash, and completes the item with the result, only while its attempt is still the current one. The requester learns the result from a fact.

**Why this priority**: This is what the Runner is for in the design (docs/architecture/communication.md): Studio and the Orchestrator never call a Runner, they create work it takes. Without it nothing upstream can be built.

**Independent Test**: An end-to-end test starts the Runner process against the development PostgreSQL, Docker and the session image, enqueues one item with input files already in the content store, waits for the end fact, and checks the result, the new files' content by hash, the evidence, the run's facts, the item's state and that no container or run folder is left.

**Acceptance Scenarios**:

1. **Given** the Runner process running and idle, **When** a requester commits a valid `session.run` work item, **Then** the Runner claims it within one second of the commit, with attempt number 1, and the run starts.
2. **Given** a transaction that enqueues a work item, **When** it rolls back, **Then** the Runner never sees the item.
3. **Given** a claimed item whose run lasts longer than the lease, **When** the run goes on, **Then** the Runner renews the lease before it runs out and no other claim receives the item.
4. **Given** a run that succeeded, **When** the Runner completes the item, **Then** the item is completed, the end fact holds the result with every new file's path, hash and size, and each file's content and the evidence document are in the PostgreSQL content store under their hashes.
5. **Given** input files whose content is in the PostgreSQL content store, **When** the run prepares its folder, **Then** each file is written at its exact path with content matching its hash; a file whose content is missing or does not match fails the attempt with `content-missing` or `content-mismatch`, as with the local store.
6. **Given** a completion whose response was lost, **When** the Runner finishes again with the same attempt, **Then** the queue answers that this attempt already ended the way it first did, which is not a refusal, and nothing new is stored.
7. **Given** the Runner process receives a stop signal while a run is in progress, **When** it stops, **Then** it claims nothing more, cancels its runs, removes their containers and folders, and finishes each attempt with its `interrupted` result, which the queue counts as a failed attempt: below the attempt limit the item goes back to the queue, at the limit it is given up; then it exits.

---

### User Story 2 - Only the current attempt counts, and failures retry up to a limit (Priority: P1)

A run that does not succeed fails its attempt, and the item goes back to the queue for a new attempt from scratch. A Runner that hangs, crashes or loses PostgreSQL in the middle of a run can come back late: its lease runs out, the item goes back to the queue, and anything the old attempt sends afterwards, a renewal or a result, is refused and changes nothing. After a set number of failed attempts, the item is given up and the requester learns it.

**Why this priority**: "One attempt counts" is an invariant of the architecture (docs/architecture/overview.md); a late result accepted after a new attempt started would make Studio record a version from work nobody tracks, and an item that always fails must stop.

**Independent Test**: Fast tests with the in-memory queue and a fake clock fail attempts, let leases run out, claim again, and send late renewals and results; contract tests against PostgreSQL prove that concurrent claims never share an item and that a late result racing a new claim is refused.

**Acceptance Scenarios**:

1. **Given** a claimed item below the attempt limit, **When** its run ends with any outcome other than `succeeded`, **Then** the attempt is recorded as failed with its diagnostic, the result is recorded as a fact, and the item is waiting again; the next claim starts the next attempt.
2. **Given** a claimed item whose lease ran out, **When** a Runner claims, **Then** it receives the item with the next attempt number, and the old attempt is recorded as ended because its lease ran out, counting as a failed attempt.
3. **Given** attempt 1 lost its lease and attempt 2 holds the item, **When** attempt 1 renews or finishes, **Then** the queue refuses it as no longer current and stores nothing of attempt 1's result.
4. **Given** an attempt whose lease ran out and that nobody claimed again yet, **When** that attempt renews or finishes, **Then** it is refused as no longer current.
5. **Given** a Runner whose renewal is refused or cannot reach PostgreSQL before its lease ends, **When** that happens, **Then** the Runner stops the run as it does on a cancel, removes its container and folder, and does not finish the attempt.
6. **Given** several claimers and many waiting items, **When** they claim at the same time, **Then** no item is ever held by two attempts with a valid lease, and every item ends exactly once.
7. **Given** an item on its last allowed attempt, **When** that attempt fails or its lease runs out, **Then** the item is given up, never claimed again and never recorded as completed, and the requester learns it from a fact that lists every attempt and how it ended.
8. **Given** a configured session image missing from the machine and the default attempt limit, **When** an item is enqueued, **Then** the Runner fails it with `image-missing` three times, the item is given up, and nothing is pulled.

---

### User Story 3 - A contract of instructions, a skill and files (Priority: P1)

An engineer building Studio or the Orchestrator sends a step request that carries instructions, a skill and files, and receives a result that lists files. The request no longer has `expectFields`, the result no longer has `fields`, and the Runner no longer reads `output/fields.json`, as docs/architecture/decisions.md ("Runner contract: instructions, a skill and files") and the page already say.

**Why this priority**: The page and decisions changed the contract in PR #28; the code still carries the old one, and the work item's payload is built on it, so it must change before anything enqueues.

**Independent Test**: Fast tests validate requests and results against the shared schemas: a request with `expectFields` and a result with `fields` are refused; a run whose session writes `output/fields.json` returns only the files under `output/files/`.

**Acceptance Scenarios**:

1. **Given** a step request with `expectFields`, **When** it is validated, **Then** it is refused as an unknown key: for `run-step` with exit code 2, and on the queue when it is enqueued.
2. **Given** a succeeded run, **When** the result is built, **Then** `output` holds only `files`.
3. **Given** a session that writes `output/fields.json` next to `output/files/`, **When** the output is collected, **Then** the file is ignored and the result lists only what is under `output/files/`.
4. **Given** a claimed item whose request the Runner refuses, such as a skill missing from its workspace, **When** the Runner takes it, **Then** nothing starts, the attempt fails with `request-invalid`, and a run event fact lists the problems.

---

### User Story 4 - Sessions on OpenCode's official image, with OpenCode Go and OpenRouter by API key (Priority: P1)

An engineer prepares a Runner machine with one repository command that makes OpenCode's official image, pinned by digest, available, with no Claude Code and no Node, and with a credentials folder holding one API key file per provider, `opencode-go` and `openrouter`. A session whose model is `opencode-go/<model>` answers through OpenCode Go with that key, and a subagent on an `openrouter/<vendor>/<model>` model answers through OpenRouter in the same run.

**Why this priority**: The page and decisions name these two providers by API key and the official image; the current image and tests still depend on a Claude Code token and the Claude Code CLI.

**Independent Test**: An end-to-end run whose main session uses an OpenCode Go model and starts a subagent on an OpenRouter model ends `succeeded`, and its evidence shows each session's model and provider with token counts; the same run with the `opencode-go` key file missing from the credentials folder does not succeed.

**Acceptance Scenarios**:

1. **Given** the repository command that prepares the session image, **When** it runs, **Then** the image on the machine is OpenCode's official image with the pinned digest, and it holds no Claude Code, no Node and nothing of the machine.
2. **Given** a credentials folder with `opencode-go` and `openrouter`, and a workspace whose OpenCode configuration names each file by its path in the container, **When** a run uses an OpenCode Go main model and an OpenRouter subagent, **Then** the run succeeds and the evidence records both sessions with their model, provider and token counts.
3. **Given** a credentials folder without `opencode-go`, **When** a run uses an OpenCode Go model, **Then** the run does not succeed, which proves the key file is what reaches the provider.
4. **Given** a configuration naming the session image without a digest, **When** it is validated, **Then** it is refused with exit code 2 (spec 004, T064).

---

### User Story 5 - The Runner on Linux (Priority: P2)

An engineer runs the Runner on a Linux machine with Docker. The files a session writes can be deleted by the engineer's user, so the Runner always deletes its run folder, and the session can read a credentials file readable only by its owner (mode 600).

**Why this priority**: The proof ran on macOS only; the page lists file ownership and the credentials' mode on Linux as not decided yet.

**Independent Test**: A recorded run on a Linux machine, named in the plan, shows a container started with the Runner's options writing files and folders under its output, the Runner's user deleting the run folder with no error, and the container reading a credentials file of mode 600 owned by that user.

**Acceptance Scenarios**:

1. **Given** a run on Linux whose container writes files and folders under `output/files/`, **When** the run ends, **Then** the Runner deletes the whole run folder as the engineer's user, with no leftover and no error.
2. **Given** credentials files of mode 600 owned by the engineer on Linux, **When** a container runs with the Runner's options, **Then** it reads them.
3. **Given** the same options on macOS, **When** the full check runs, **Then** every test passes unchanged.

---

### User Story 6 - Follow-ups of the first Runner (Priority: P3)

The engineer who runs the Runner unattended needs the follow-ups that spec 004 left for the queue Runner (T062, T064, T066, T068) and the five findings of the code review of the current Runner.

**Why this priority**: Each is small and touches the same code; none blocks User Stories 1 to 5.

**Independent Test**: Each change has a test that fails on today's code and passes after it, as in spec 004's follow-ups.

**Acceptance Scenarios**:

1. **Given** no unreachable grace in the configuration, **When** it is validated, **Then** the default is 60 seconds (T066).
2. **Given** a run folder the Runner cannot delete after the result, **When** the run ends, **Then** the outcome does not change, the Runner reports it on standard error and as a run event fact, and the process keeps taking work (T068).
3. **Given** an unexpected error inside a run, **When** the command handles it, **Then** it still writes a `failed` result with `runner-failed` and exits 1, or exits 3 with the reason on standard error when the result cannot be written; it never exits 1 without a result.
4. **Given** a `--workspace` path with a comma, **When** `run-step` starts, **Then** it is refused with exit code 2 and no result, instead of a failed run.
5. **Given** an end-to-end run with one readable session, **When** its usage is checked, **Then** the test fails if usage is missing.
6. **Given** a container that disappears while the Runner waits for it, and a result file that someone else created during the run, **When** each happens, **Then** a test shows `container-failed` and exit code 3 respectively.
7. **Given** the dead code the review listed, **When** this spec is done, **Then** it is gone and the checks still pass.

---

### Edge Cases

- A Runner that crashes in the middle of an attempt leaves the item claimed until its lease runs out; then it is claimable with the next attempt number. Returning it sooner needs Runner identity and sign of life, which are in the Foundation.
- A Runner that hangs and wakes after its lease ran out learns it on its next renewal or finish, which is refused; it stops the run and records no result. Content it already uploaded is harmless: content by hash is shared and never tied to an attempt.
- A late finish of an attempt whose lease ran out is refused whatever the order of a new claim. A finish whose lease is still valid locks the item first, so a concurrent claim never gets it.
- A connection lost while the Runner finishes leaves the outcome unknown; finishing again with the same attempt tells whether the first finish was stored, so the Runner never retries blindly.
- PostgreSQL unreachable when the Runner process starts: the process waits and retries, reporting on standard error, and claims nothing until it connects.
- A paid failure, such as a session that times out, runs again on each attempt up to the attempt limit; with the default limit of 3 and a timeout of 30 minutes, one item may use 90 minutes of a model.
- Two Runner processes on the same runs folder: the docs require one Runner configuration per runs folder (T062).
- Lease times are measured by the database's clock, so Runners on different machines agree on when a lease ends; the domain receives that time as data.
- An item of a type no running Runner takes waits; it is not given up for waiting.
- The integration and end-to-end tests fail, never skip, when PostgreSQL, Docker, the image or a credential is missing.

## Requirements *(mandatory)*

### Functional Requirements

#### The session work item

- **FR-001**: `session.run` MUST have two owners, Studio and the Orchestrator, and `packages/contracts` MUST accept a list of owners for a type, so either may produce it and no other component may. Its payload MUST be the step request without `runId` and `attempt`: the session (instructions, skill, model, context limit, timeout), the artifacts and the person's input. It MUST be validated by its schema in `packages/contracts` before it is stored and again when the Runner reads it.
- **FR-002**: The step request the Runner runs MUST be built from the claimed item only: its payload, its id as `runId` and the attempt number the claim gave as `attempt`; nothing of an earlier attempt is reused.

#### The work queue

- **FR-003**: A requester MUST be able to enqueue one or more work items inside a database transaction it already holds, so they commit or roll back with its other changes. A refused call MUST store none of its items. Every item MUST pass the written-form validation of spec 001, be of a work type, and come from one of its owners.
- **FR-004**: An item id MUST be unique; enqueueing an id already stored MUST be refused as a duplicate and leave the stored item unchanged.
- **FR-005**: Enqueueing MUST wake waiting Runners on commit, and Runners MUST also check on a polling interval, so an item is claimed within one second of its commit when a Runner has a free place, and within the polling interval plus one second when the wake-up is lost.
- **FR-006**: A claim MUST give at most one item: the oldest waiting item of the types the Runner takes, or a claimed item of those types whose lease ran out. It MUST start a new attempt numbered one more than the item's last, and give the time its lease ends. Two claims MUST NOT receive the same item.
- **FR-007**: The lease MUST last a set time, configuration with a default of 2 minutes, measured by the database's clock; the current attempt MUST be able to renew it, after which it ends a full lease time later. The Runner MUST renew about every 30 seconds while a run lasts, and MUST judge how much of its lease is left from the time left the database reports, never by comparing its clock with the database's.
- **FR-008**: Renewing or finishing an attempt MUST name the item and the attempt number, and MUST be refused, storing nothing, unless that attempt is the item's current one and its lease has not run out.
- **FR-009**: Finishing again with an attempt that the Runner already finished MUST answer how that attempt ended, distinct from a refusal, and store nothing new, whatever happened to the item since. An attempt ended because its lease ran out was never finished, so finishing it is refused (FR-008).
- **FR-010**: Only a `succeeded` result MUST complete the item. Every other result MUST fail the attempt with its diagnostic, and an attempt whose lease ran out MUST count as a failed attempt. A failed attempt below the limit MUST return the item to the queue, claimable again at once, with no wait. The docs MUST state the cost this implies: a paid failure, such as a timeout, may run up to the attempt limit times.
- **FR-011**: After a set number of failed attempts, configuration with a default of 3, the item MUST be given up: never claimed again and never recorded as completed.
- **FR-012**: The queue MUST record every attempt with its number, when it was claimed, when its lease last ran to, and when and how it ended: completed, failed with its diagnostic, or lease ran out. Items and attempts MUST NOT be deleted, except by `bun run db:recreate`; no trigger protects them from changes.
- **FR-013**: When one transaction changes an item and writes facts, it MUST lock the item before taking the fact write lock, and the queue MUST document this order (spec 002, T064).
- **FR-014**: The queue belongs to no component and never calls one; its code and SQL live in `packages/work-queue`.

#### The facts of an item

- **FR-015**: Every attempt that ends MUST be recorded as a fact owned by the Runner, in the same transaction that changes the item: the attempt's result when the Runner finished it, or that its lease ran out. When that transaction completes or gives up the item, the fact MUST say so and, when given up, list every attempt's number and how it ended. Each item ends exactly once, and the requester learns it through its fact reader.
- **FR-016**: The result of every attempt that produced one MUST be in its fact, also when the item goes back to the queue, so the usage and evidence of a failed attempt are never lost.

#### Content and run events in PostgreSQL

- **FR-017**: The PostgreSQL ContentStore MUST store each content once under its hash, verify the hash on every read, never expose partial content under a hash, and pass the same ContentStore contract suite as the local folder store and the fake. Its SQL and adapter live in `apps/runner`.
- **FR-018**: The PostgreSQL RunEvents MUST record every run event as a fact owned by the Runner, of its own type, version 1, citing the work item that caused it, validated by its schema in `packages/contracts`. A run event that cannot be written MUST NOT change the run; the Runner reports it on standard error.
- **FR-019**: The local adapters of WorkSource, ContentStore and RunEvents MUST stay, behind the same ports, for `run-step`; the contract suites MUST run on the fake, the local adapter and the PostgreSQL adapter.

#### The Runner process

- **FR-020**: The Runner MUST run as a long-lived process, started by a command with its configuration and workspace as arguments, that connects to PostgreSQL, takes `session.run` items and runs up to `runsAtOnce` of them at the same time. It MUST claim an item only when it has a free place under that limit, so no item waits claimed while no place is free.
- **FR-021**: An invalid configuration, workspace or argument MUST stop the process before it claims anything, with exit code 2. The database connection MUST come from `DATABASE_URL`, as in `.env.example`, never from the workspace or the request. When PostgreSQL is unreachable, the process MUST wait and retry, reporting on standard error.
- **FR-022**: On a stop signal, the process MUST stop claiming, cancel every run in progress, remove its containers and folders, finish each attempt with its `interrupted` result, which counts as a failed attempt under FR-010 and FR-011, and exit.
- **FR-023**: When a renewal is refused, or the lease would run out without a successful renewal, the Runner MUST stop that run as on a cancel and MUST NOT finish the attempt.
- **FR-024**: A claimed item whose request the Runner refuses (the full step request schema, the timeout ceiling, the skill in its workspace) MUST start nothing and fail the attempt with the new diagnostic `request-invalid`, outcome `failed`, with the problems in a run event fact.

#### The contract without fields

- **FR-025**: The step request MUST NOT have `expectFields`; the result's `output` MUST hold only `files`; the Runner MUST NOT read `output/fields.json`, and anything under `output/` other than `output/files/` is ignored. The result's closed list of diagnostics gains `request-invalid`. The shared schemas in `packages/contracts`, `run-step` and their tests change together.

#### The session image and AI providers

- **FR-026**: The session image MUST be OpenCode's official V2 image pinned by digest (OpenCode 2.4.5), with no Claude Code and no Node, made available on the machine by one repository command that pulls exactly that digest; the configuration MUST name the image by digest and be refused without one; the Runner never pulls or builds an image while it runs. No Dockerfile stays.
- **FR-027**: Sessions MUST reach OpenCode Go and OpenRouter with the API key files `opencode-go` and `openrouter` of the credentials folder, mounted read-only and named by path in the workspace's OpenCode configuration. Nothing of the `claude-agent` provider, the Claude Code token or its entrypoint stays in the repository's code and tests.
- **FR-028**: The end-to-end tests MUST prove that the `opencode-go` key reaches the OpenCode Go provider inside the session container: a run on an OpenCode Go model succeeds with the key, and does not succeed without it.

#### Linux

- **FR-029**: The session container MUST run as the user and group ids of the process that runs the Runner, on every machine. On Linux, that user MUST be able to delete every file and folder a session writes, and a session MUST be able to read credentials files of mode 600 owned by that user; this is proven once on a Linux machine, with the evidence recorded in the feature folder.

#### Follow-ups of spec 004 and the code review

- **FR-030** (T062): The docs MUST state one Runner configuration per runs folder; no mechanism enforces it.
- **FR-031** (T064): A run MUST start only the image the configuration pins by digest (FR-026).
- **FR-032** (T066): The default unreachable grace MUST be 60 seconds.
- **FR-033** (T068): A run folder the Runner cannot delete after the result MUST be reported on standard error and as a run event fact, without changing the outcome; the process keeps taking work.
- **FR-034**: The five findings of the code review MUST be fixed, each with a test that fails on today's code: an unexpected error inside a run still writes a `runner-failed` result, or exits 3 when it cannot; a comma in `--workspace` is refused with exit code 2; the end-to-end usage assertion fails when usage is missing; the two failure paths named in the plan get tests; the dead code the plan lists is removed.

#### Tests and docs

- **FR-035**: Fast tests MUST run without a database, Docker or credentials, using the fakes and a fake clock. The contract suites and end-to-end tests MUST run against the development PostgreSQL, Docker, the image and the test credentials, and fail when any is missing.
- **FR-036**: The test credentials MUST be a folder outside the repository with `opencode-go` and `openrouter`; the paid requests per full check MUST be counted from each run's evidence and stay at or under 60, with no paid test retried. Tests that end without `succeeded` MUST set the attempt limit so that retries add no paid requests beyond the count.
- **FR-037**: The pull request MUST update the docs it leaves outdated. Architecture pages describe only the target design, with no build status: the page (the command, the configuration, the image, the outcomes and the open items of "Not decided yet" this spec closes), docs/architecture/communication.md and docs/architecture/overview.md (the session work item, its two owners, retries and their cost, the end facts), and the Repository item of docs/architecture/decisions.md. What is built goes to docs/architecture/status.md ("Build status"), which docs PR 913 introduces. Contributing and agent docs: How we work (the test credentials and paid requests without Claude Code), `.env.example`, `AGENTS.md`, `apps/runner/AGENTS.md` and the new `packages/work-queue/AGENTS.md`.

### Key Entities

- **Session work item**: a `session.run` work item asking the Runner to run one artifact session, produced by Studio or the Orchestrator; its payload is the step request's session, artifacts and input (FR-001).
- **Attempt**: one claim of an item, with its number, its lease and how it ended; only the current attempt counts. Its number is the step request's `attempt`.
- **Lease**: the time until which the current attempt holds its item, renewed while the run lasts, measured by the database's clock.
- **Attempt limit**: how many failed attempts an item may have before it is given up.
- **Attempt fact**: the Runner's fact recorded in the transaction that ends an attempt; it also says when the item completed or was given up.
- **Content**: bytes stored once in PostgreSQL under their `sha256:` hash: input files, new files and evidence documents.
- **Run event fact**: a run event recorded as a fact owned by the Runner, citing the work item.

## Out of Scope *(mandatory)*

- Network isolation of the session container and the egress allowlist (Foundation).
- Runner identity and sign of life, a Runner stopping itself after about two minutes without PostgreSQL beyond FR-023, and the Orchestrator declaring `runner.lost` (Foundation; docs/architecture/communication.md, Runners).
- Sessions that change code, Git and the Git credential (a later spec of the Pilot).
- S3-compatible storage for large files; a size limit for content beyond what PostgreSQL accepts.
- Building Studio or the Orchestrator, or wiring them to the queue; the tests play the requester. A command to enqueue items by hand.
- Cancelling an enqueued item, priorities between items, a wait between attempts, and a failure that skips the remaining attempts.
- Reopening a given-up item; a requester that wants to try again enqueues a new item.
- A database user per component, and restricting which user may enqueue or claim which types (spec 002, T047).
- Removing credential values from the evidence (spec 004 follow-up).
- Follow-ups of spec 002 other than T064 (the lock order of FR-013); T048 only if the plan adds a lock by key.
- A Linux job in the full check; the Linux proof is a recorded run.
- An optional image for the `claude-agent` provider.

## Deployment Context *(mandatory)*

- The Runner runs on an engineer's machine or a Pilot machine, macOS or Linux, with Docker, next to the company's PostgreSQL; it has no network entry point of its own. OpenCode's server in each run's container is published only on `127.0.0.1`.
- The Pilot runs one Runner; the queue's guarantees do not depend on that number.
- The session container has open network access and can read the credentials folder until the Foundation (the page, "No network isolation yet"); reviewers judge severity against that.
- Before the first release, data is disposable: `bun run db:recreate` and the integration tests drop it freely.
- Tests run against the shared development PostgreSQL of `docker-compose.yml`, one integration run at a time; the merge gate is the full `bun run check` run locally on macOS, with Docker, the image and the test credentials.

## Critical Invariants *(mandatory)*

Each of these needs proof that its test fails without the behavior: break the behavior, run the test, see it fail, restore it.

- **CI-001**: Two claims never receive the same item, and an item never has two attempts holding a valid lease at once (FR-006, SC-002).
- **CI-002**: Only the current attempt with a lease that has not run out can renew or finish; anything from another attempt is refused and stores nothing, even when it races a new claim (FR-008, SC-003).
- **CI-003**: Every item ends exactly once, completed or given up, and the fact that says so commits in the same transaction (FR-011, FR-015, SC-004).
- **CI-004**: A Runner whose lease is refused or runs out stops the run and never finishes the attempt (FR-023, SC-005).
- **CI-005**: Content read from the PostgreSQL store is always checked against its hash; content that does not match never reaches the run folder (FR-017, SC-006).
- **CI-006**: An enqueued item commits or rolls back with the requester's transaction, and a refused call stores none of its items (FR-003).
- **CI-007**: Only `succeeded` completes an item; any other result returns it to the queue or gives it up (FR-010, SC-005).

## Success Criteria *(mandatory)*

### Measurable Outcomes

Each acceptance criterion MUST be verifiable by a deterministic test or script. Quatilo's own development specs do not require production metrics, launch metrics or rollback metrics.

- **SC-001**: Every acceptance scenario of User Stories 1 to 4 and 6 is covered by a test that fails when the behavior it covers is removed: fast tests with fakes and a fake clock for the logic, and tests against PostgreSQL, Docker and the image for what depends on them.
- **SC-002**: With 4 concurrent claimers and 400 items, some attempts failing and some leases left to run out, every item ends exactly once, no item is held by two attempts with a valid lease at once, and every item's attempt numbers are unique and increasing.
- **SC-003**: A deterministic integration test that controls the order of a new claim and a late finish of the old attempt shows the finish refused when the claim goes first; removing the current-attempt check makes it fail.
- **SC-004**: For every item that ended, exactly one fact says it completed or was given up, written in the transaction that ended it; rolling that transaction back leaves neither.
- **SC-005**: With a fake clock, a run whose renewal is refused, and a run whose renewal cannot reach the queue before the lease ends, are each stopped with their container removed and no finish sent; a run with each non-succeeded outcome returns its item to the queue below the limit and gives it up at the limit.
- **SC-006**: The PostgreSQL ContentStore passes the same contract suite as the folder store and the fake, including content whose stored bytes do not match their hash.
- **SC-007**: One end-to-end run through the queue with an OpenCode Go main model and an OpenRouter subagent ends `succeeded`, with both sessions in the evidence; the same run without the `opencode-go` key does not succeed.
- **SC-008**: A recorded run on a Linux machine shows the run folder deleted with no leftover after a container with the Runner's options wrote files, and a credentials file of mode 600 read by it.
- **SC-009**: The session image on the machine has the pinned digest and contains no `claude` and no `node` executable.
- **SC-010**: No code, fixture or test uses `expectFields`, `output.fields` or `output/fields.json`, except the tests that assert a request with `expectFields` or a result with `fields` is refused and that `output/fields.json` is ignored; nothing mentions the `claude-code` credential or the `claude-agent` provider outside `specs/`; and the full check passes with its paid request count at or under 60.
- **SC-011**: The documentation check passes, the docs FR-037 names state what this spec decided, and screenshots of every changed page are reviewed before completion is reported.

## Assumptions

- Specs 001, 002 and 004 are on `main`; this spec reuses the envelope and validation of spec 001, the fact log's write lock, notifications, polling and `db:recreate` of spec 002, and the Runner, its ports and its contract suites of spec 004.
- The page is approved, so this spec implements it and changes it only where an answer above fills a gap. The scope is the page's "Next" list as merged in PR #28; docs PR 913 moves that list, with all build status, to docs/architecture/status.md without changing it, and this branch is rebased on `main` after 913 merges, before the docs of FR-037 are written.
- Behavior is cited from the design pages (the page, communication.md, overview.md, decisions.md); statements of what is built or comes next are cited from docs/architecture/status.md once it exists.
- Items are claimed in the order they were asked for; there are no priorities.
- The timings and the attempt limit are configuration (docs/architecture/communication.md, "Timings are configuration"), in the Runner's configuration file.
- The database user is the development one until a user per component is decided.
- The concurrency of SC-002 is proven although the Pilot runs one Runner, since the guarantee is the queue's and is cheap to test now.
- OpenCode Go is reached with a subscription API key, with usage limits rather than a per-request price; OpenRouter costs per request.
