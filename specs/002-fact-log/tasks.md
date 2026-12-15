---

description: "Tasks for the fact log (002)"
---

# Tasks: Fact Log

**Input**: Design documents from `specs/002-fact-log/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/public-api.md, quickstart.md

**Tests**: Tests are required for real behavior and relevant failure paths. Use `bun test`; place infrastructure-dependent integration tests under an `integration` directory. Fast tests run with `bun run test:fast`; the full suite runs with `bun run test`. Include deterministic verification scripts and `bun run check` as the final gate.

**Organization**: Tasks are grouped by user story to enable independent implementation and testing of each story.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: Which user story this task belongs to (US1 to US4)
- Include exact file paths in descriptions

## Path Conventions

- The feature lives in the new workspace `packages/fact-log/`, with its SQL in `packages/fact-log/sql/`; the recreate command lives in `scripts/`; no component in `apps/` changes, and `packages/contracts/` does not change
- Fast tests live in `packages/fact-log/test/`; tests that need PostgreSQL live in `packages/fact-log/test/integration/`
- Integration tests need `bun run db:up` and `DATABASE_URL` from `.env.example` (quickstart.md); the development database is shared by every worktree, is never stopped by a task, and serves one integration run at a time

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Create the package and wire it into the repository's checks

- [x] T001 Run `bun run feature:sync` once harness batch 3 is on `main`, then confirm that the compose project name is fixed so every worktree shares one development database, and how the harness keeps integration runs one at a time; if a name, port or command differs from this plan, update quickstart.md and the tasks below before going on
- [x] T002 Create `packages/fact-log/package.json` (`@quatilo/fact-log`, private, `type: module`, `exports` `"."` → `./src/index.ts`, dependencies `postgres` `4.2.0` exact and `@quatilo/contracts` `workspace:*`, devDependency `@types/bun` `1.4.5`), `packages/fact-log/tsconfig.json` extending `../../tsconfig.base.json` with `src`, `test` and `scripts`, and an empty `packages/fact-log/src/index.ts`; run `bun install` and commit `bun.lock`
- [x] T003 [P] Confirm that `bun run typecheck` type-checks `packages/fact-log`: `scripts/typecheck.ts` finds every workspace with a `tsconfig.json` by itself since harness batch 3, so no list changes
- [x] T004 [P] Add `"db:recreate": "bun scripts/db-recreate.ts"` and the dev dependency `postgres` `4.2.0` (exact) to the root `package.json`, for the scripts (research R11)
- [x] T005 [P] Write `packages/fact-log/AGENTS.md`: what the package holds, that it belongs to no component and never calls one, that it owns `sql/schema.sql` and that the file is listed in `schemaFiles` of `scripts/db-recreate.ts`, the shared development database (`bun run db:up`, never stopped, one integration run at a time), `DATABASE_URL` from `.env.example`, `bun run db:recreate`, that integration tests drop the `quatilo` schema, and fast versus `integration` tests

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: The fact log's SQL, the recreate function, the row mapping, the errors and the integration test setup that every story uses

**⚠️ CRITICAL**: No user story work can begin until this phase is complete

- [x] T006 Write `packages/fact-log/sql/schema.sql` with the `quatilo.facts` columns, the indexes and `quatilo.reader_positions` as in data-model.md, without the write-lock trigger, the change and truncate triggers or the approval constraint, which their stories add
- [x] T007 Implement in `scripts/db-recreate.ts` the registry `schemaFiles = ["packages/fact-log/sql/schema.sql"]`, `checkSchemaFiles(root)` that compares it with every `.sql` file under `apps/*/sql/` and `packages/*/sql/` and returns one problem per unlisted or missing file, and `recreateDatabase(sql, root)`: in one transaction, `set local lock_timeout = '10s'`, `drop schema if exists quatilo cascade`, `create schema quatilo` and each file in order through `sql.unsafe`, with an error that names a failing file (research R11; contracts/public-api.md, Repository tooling)
- [x] T008 [P] Implement `databaseUrl(env)` and `describeTarget(url)`, which returns `host:port/database` without user or password, in `scripts/database.ts` (contracts/public-api.md, Repository tooling)
- [x] T009 [P] Write fast tests in `packages/fact-log/test/row.test.ts` for the mapping: a written event to a row (`actor` split, absent optional fields as null), and a row to the read form (`order` from a bigint string, `time` as given, null optional columns left out), and the read form passes the contract's `readEvent` (moved by T056 to T058)
- [x] T010 Implement `toRow` and `fromRow` in `packages/fact-log/src/row.ts` until T009 passes, and the column list that selects `time` as `to_char(time at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')` (research R4)
- [x] T011 [P] Implement `FactWriteRefused`, `ReaderStopped` and `isLostConnection` in `packages/fact-log/src/errors.ts` (data-model.md, Errors; research R10), with fast tests in `packages/fact-log/test/errors.test.ts` for each lost-connection code, errno and SQLSTATE and for errors that are not one (`23505`, `P0001`, a plain `Error`) (moved by T056 to T058)
- [x] T012 [P] Write `packages/fact-log/test/fixtures.ts`: builders for `plan.approved` and `session.run` written events with a fresh UUID per call, reusing the shapes of `packages/contracts/test/fixtures.ts`
- [x] T013 Write `packages/fact-log/test/integration/setup.ts`, importing `databaseUrl`, `describeTarget` and `recreateDatabase` from the root `scripts/`: open a pool from `databaseUrl()`, run `select 1` with a 5-second connect timeout and throw `Cannot reach the database at <target>: <error>` if it fails, so `beforeAll` fails and no test is skipped; `recreateDatabase` before each file; helpers to insert a raw row directly, to list facts, and to read a backend's `wait_event_type`
- [x] T014 Export the error classes from `packages/fact-log/src/index.ts`; `databaseUrl` and `recreateDatabase` stay repository tooling, not package exports

**Checkpoint**: `bun run typecheck` and `bun run test:fast` pass; the integration setup can recreate the schema

---

## Phase 3: User Story 1 - Write facts that every reader sees in the same order (Priority: P1) 🎯 MVP

**Goal**: Facts are validated, numbered by the database, visible only on commit, in the order of their numbers, and never changed

**Independent Test**: `bun test packages/fact-log/test/integration/schema.test.ts packages/fact-log/test/integration/write.test.ts packages/fact-log/test/integration/order.test.ts packages/fact-log/test/integration/concurrency.test.ts`, with no reader position involved except in the concurrency test

### Tests for User Story 1

Write these tests first and make sure they fail before implementation.

- [x] T015 [P] [US1] Fast tests in `packages/fact-log/test/write.test.ts`: with a transaction stub that fails if any query is made, each of the four contract refusal categories and a `session.run` throw `FactWriteRefused` with that category before any SQL, a refused event among valid ones throws before any SQL, and an empty list returns `[]` without SQL (moved by T056 to T058)
- [x] T016 [P] [US1] Integration tests in `packages/fact-log/test/integration/schema.test.ts`:
  - a stored `plan.approved` has each envelope field in its column with the catalog types of data-model.md, `payload` as `jsonb` and a database-assigned `order_number` (US1-1)
  - `update`, `delete` and `truncate` fail with `P0001` and leave the row unchanged (US1-7, SC-005)
  - a direct insert of `plan.approved` with actor kind `component` or `agent-session` fails on `plan_approved_by_person` (US1-9)
  - the three indexes exist with their columns, and with `enable_seqscan` off each lookup by artifact, actor and flow run uses its index (FR-005)
- [x] T017 [P] [US1] Integration tests in `packages/fact-log/test/integration/write.test.ts`:
  - a write in a rolled-back transaction is never stored (US1-2)
  - each contract refusal and a `session.run` store nothing (US1-5)
  - a `plan.approved` produced by `orchestrator` is refused (FR-022)
  - a call with one refused event among valid ones stores none of its facts, even when the caller catches the refusal and commits (US1-6)
  - after an accepted call, a refused call that the caller catches and commits keeps the accepted call's facts and none of the refused call's; when the caller lets the refusal through `sql.begin`, neither call's facts are stored (US1-6)
  - a duplicate stores none of its call's facts and leaves the caller's transaction aborted
  - writing a stored id again throws `duplicate` and leaves the stored row unchanged (US1-8)
  - two events with the same id in one call throw `duplicate` and store nothing
  - a fact written with a `-03:00` time reads back as the same instant in UTC with microseconds (spec Edge Cases)
  - `writeFacts` returns each id with its order number in input order
- [x] T018 [P] [US1] Integration test in `packages/fact-log/test/integration/order.test.ts` (US1-3, SC-003):
  - writer A writes and stays open, and writer B starts a write
  - the test waits until B's backend shows `Lock/advisory` or B's write returns
  - if B returned, commit B and assert that a reader query does not see n+1 without n, which fails without the lock
  - otherwise commit A, then B, and assert both are visible with B's number above A's
  - the same case with A rolling back: B proceeds and gets a higher number
- [x] T019 [P] [US1] Integration test in `packages/fact-log/test/integration/concurrency.test.ts` (US1-4, SC-002, FR-018; observer part in US1, readers after T029), with a 60-second timeout:
  - 8 writers each commit 200 facts one per transaction, and every fifth transaction writes an extra fact and rolls back
  - 4 readers run during the writes: names `a`, `b` and two instances of `c`; each handler inserts `(reader name, fact id, order)` into a test table through `tx`
  - an observer polls `select order_number from quatilo.facts` and fails on any newly visible number below its maximum seen
  - after the writers finish and every position reaches the last number, each reader name has handled exactly the 1 600 committed ids once each, in increasing order, and no rolled-back id
  - this task depends on T027 to T029 (US2) for the readers; until they exist, the observer part runs alone

### Implementation for User Story 1

- [x] T020 [US1] Implement `writeFacts(tx, events)` in `packages/fact-log/src/write.ts` (research R7):
  - validate every event with `validateEventForWrite` and check its kind in `eventTypes` before any SQL
  - one multi-row `insert into quatilo.facts … returning id, order_number`
  - one `select pg_notify('quatilo_facts', '')`
  - map `23505` on `facts_id_key` to `FactWriteRefused` `duplicate`
  - return ids with numbers in input order; export it from `packages/fact-log/src/index.ts`
- [x] T021 [US1] Add the `facts_write_lock` statement trigger and its function to `packages/fact-log/sql/schema.sql` (data-model.md `facts_write_lock`; research R6)
- [x] T022 [US1] Add the `facts_never_change` and `facts_never_truncate` triggers and their function to `packages/fact-log/sql/schema.sql` (data-model.md `facts_never_change`, `facts_never_truncate`)
- [x] T023 [US1] Add the `plan_approved_by_person` check to `quatilo.facts` in `packages/fact-log/sql/schema.sql` (data-model.md `plan_approved_by_person`)
- [x] T024 [US1] Prove CI-001 to CI-003 (manual, labeled): in a scratch change, remove the `facts_write_lock` trigger and run `packages/fact-log/test/integration/order.test.ts` (CI-001, SC-003); remove the `facts_never_change` and `facts_never_truncate` triggers and run `schema.test.ts` (CI-002); remove the `plan_approved_by_person` check and run `schema.test.ts` (CI-003); confirm each fails for the stated reason, restore the file, confirm all pass, and record the failing output under Evidence

**Checkpoint**: Facts are written in order and kept; T015 to T018 pass, and T019's observer passes

---

## Phase 4: User Story 2 - Read every fact once and keep the place (Priority: P2)

**Goal**: Named readers handle each fact once, in order, with the position stored in the same transaction, and stop on unknown facts and handler failures

**Independent Test**: `bun test packages/fact-log/test/integration/reader.test.ts packages/fact-log/test/integration/interruption.test.ts` over facts inserted with `writeFacts` or directly

### Tests for User Story 2

- [x] T025 [P] [US2] Integration tests in `packages/fact-log/test/integration/reader.test.ts`:
  - a new reader handles every fact from the first, in order (US2-1)
  - after `stop()` and a new reader with the same name, only later facts are handled, and the handler's insert committed with the position (US2-2)
  - a throwing handler makes `run()` reject with `handler-failed` and the order number, rolls back its insert, leaves the position unchanged and is called once (US2-3)
  - directly inserted facts of an unknown type and of `plan.approved` version 2 make `run()` reject with `refused`, the order, id, type, version and the contract's refusal, after handling the facts before it (US2-4)
  - with a test `validate` that converts, the handler receives the converted fact (US2-5)
  - readers `a` and `b` keep separate positions (US2-6)
  - instance 2 of one name waits on the position lock while instance 1 holds a fact in its handler, then handles the next fact, never the same one (US2-7, CI-005); the position row is created and committed before either instance starts, so the wait comes from `for update`, not from the row's insert
  - a handler that throws an error with `errno: "ECONNRESET"` while its transaction is healthy makes `run()` reject with `handler-failed`, with no retry (FR-016, research R10)
  - an empty reader name throws
  - after `run()` rejects with `ReaderStopped`, no backend is listening on `quatilo_facts`
- [x] T026 [P] [US2] Integration tests in `packages/fact-log/test/integration/interruption.test.ts` (US2-8, SC-004):
  - interrupt the reader at handler start, after the handler's insert but before commit, and after a commit before the next fact
  - interrupt both by terminating its backend with `pg_terminate_backend` and by ending its pool with `sql.end({ timeout: 0 })`
  - after each, assert no committed fact is handled twice and none is skipped, both when the same reader recovers by itself (terminated backend) and when a new reader with the same name starts (ended pool)

### Implementation for User Story 2

- [x] T027 [US2] Implement `createReader(sql, options)` in `packages/fact-log/src/reader.ts` (research R9):
  - each transaction ensures the position row, selects it `for update`, selects the next fact after it, validates with `options.validate ?? readEvent`, calls `handle(fact, tx)` and updates `last_order`
  - `run()` rejects with `ReaderStopped` on a refusal or a handler error; `stop()` ends after the current transaction; a second `run()` throws
- [x] T028 [US2] Handle lost connections in `packages/fact-log/src/reader.ts`: when `isLostConnection` is true for an error from the reader's own queries, or for a handler error and a `select 1` on the transaction also fails as a lost connection, wait `pollIntervalMs` and start again from the stored position (research R10)
- [x] T029 [US2] Export `createReader` and the `Reader` type from `packages/fact-log/src/index.ts`

**Checkpoint**: T025, T026 and the full T019 pass

---

## Phase 5: User Story 3 - Wake at once, and never wait forever (Priority: P3)

**Goal**: A waiting reader reacts to a committed fact at once through the notification, and within its polling interval when no notification comes

**Independent Test**: `bun test packages/fact-log/test/integration/wake.test.ts`

### Tests for User Story 3

- [x] T030 [P] [US3] Integration tests in `packages/fact-log/test/integration/wake.test.ts` (timing-based; bounds far apart). Before each timed write, the test makes sure the reader is waiting, observed from the test side: it writes a sentinel fact, waits until the reader's stored position reaches the sentinel, then waits until the reader's connections (its pool has its own `application_name`) show the `listen` on `quatilo_facts` and every other one has been `idle` for at least 200 ms, which happens only after the empty scan that follows the sentinel. A manual check (labeled) makes the reader ignore notifications and confirms the first case then fails:
  - with `pollIntervalMs` 60 000, a fact committed through `writeFacts` from another pool is handled within 1 s (US3-1, SC-006)
  - with `pollIntervalMs` 500, a fact inserted directly in SQL, which sends no notification, is handled within 1.5 s (US3-2, SC-006)
  - a raw listener on `quatilo_facts` receives exactly one notification for a rolled-back write followed by a committed write (US3-3)
  - a hand-sent `notify quatilo_facts, 'junk'` with no new fact makes the reader handle nothing and keep its position (US3-4)
  - a reader created without `pollIntervalMs` polls every 1 000 ms (FR-017)

### Implementation for User Story 3

- [x] T031 [US3] Add waiting to `packages/fact-log/src/reader.ts`: `sql.listen('quatilo_facts', …)` when `run()` starts, `unlisten` in a `finally` of `run()`, whether it resolves or rejects, and when no fact is left, wait for the notification or `pollIntervalMs`, whichever comes first, with a flag so a notification during work is not lost (research R8, R9)

**Checkpoint**: T030 passes

---

## Phase 6: User Story 4 - Recreate the database from scratch (Priority: P4)

**Goal**: One command recreates the `quatilo` schema from the SQL of every package in a fixed order, and fails clearly without a reachable database or when a package's SQL is missing from the order

**Independent Test**: `bun test scripts/integration/db-recreate.test.ts scripts/db-recreate.test.ts`, then quickstart step 1

### Tests for User Story 4

- [x] T032 [P] [US4] Integration tests in `scripts/integration/db-recreate.test.ts` (US4-1 to US4-3, SC-007):
  - with facts and positions present, `recreateDatabase` twice leaves no rows, and both runs give the same catalog snapshot (columns, constraints, indexes, triggers of the `quatilo` schema), which matches data-model.md
  - with no `quatilo` schema, it creates one
  - with a temporary root whose order lists two files and the second fails, nothing is left from the first and the error names the second
- [x] T033 [P] [US4] Fast tests in `scripts/db-recreate.test.ts` (US4-4, SC-007): `checkSchemaFiles` finds no problem in the repository, and in a temporary root names a `packages/x/sql/extra.sql` that is not listed and a listed file that is missing; spawn `bun --no-env-file scripts/db-recreate.ts` with `DATABASE_URL` empty and with `postgresql://quatilo:secret@127.0.0.1:1/quatilo` and assert exit 1, the messages of contracts/public-api.md, and that `secret` is never printed

### Implementation for User Story 4

- [x] T034 [US4] Implement the command in `scripts/db-recreate.ts` (under `import.meta.main`): run `checkSchemaFiles` before connecting, read `databaseUrl()`, connect with a 5-second connect timeout, call `recreateDatabase`, print the result with `describeTarget`, and exit 1 with the documented message on any failure

**Checkpoint**: T032, T033 and quickstart step 1 pass

---

## Phase 7: Polish & Cross-Cutting Concerns

**Purpose**: The docs changes, the suite guarantees in CI and locally, and the final gate

- [x] T035 [P] Amend the item "Repository: monorepo" in `docs/architecture/decisions.md` so the shared packages are the event contracts in `packages/contracts` and the fact log in `packages/fact-log`, with still no shared domain code (FR-023), and add a fast test in `packages/fact-log/test/docs.test.ts` that the item names `packages/fact-log` (SC-009)
- [x] T036 Extend the Development database paragraph of `docs/contributing/how-we-work.md`: `bun run db:recreate` drops and recreates the `quatilo` schema of the database `DATABASE_URL` names, and `bun run check` runs the integration tests and needs that database, while `bun run check:fast` and the commit hook do not (FR-024); add to `packages/fact-log/test/docs.test.ts` that the paragraph names `bun run db:recreate` (SC-009)
- [x] T037 [P] Fast test in `packages/fact-log/test/integration-suite.test.ts` (SC-008): spawn `bun test packages/fact-log/test/integration/schema.test.ts` with `DATABASE_URL` on `127.0.0.1:1`; assert a non-zero exit and that the output names `127.0.0.1:1`
- [x] T038 [P] Add to `scripts/check.test.ts` that the `test` script runs `integration` directories and `test:fast` ignores them (SC-008)
- [x] T039 [P] Fast test in `scripts/ci.test.ts`, parsing `.github/workflows/check.yml` with `js-yaml`, already a root dev dependency: the `check` job runs `bun run check`, has a `postgres` service whose image equals the one in `docker-compose.yml` and that has a health check, and sets `DATABASE_URL` to that service's mapped port (FR-020 in CI); `.github/workflows/check.yml` itself does not change
- [x] T040 Run `bun run docs:check` and review screenshots of `/architecture/decisions.html` and `/contributing/how-we-work.html` (manual, labeled); record them under Evidence
- [x] T041 Run quickstart.md steps 1 to 7 and record the outputs under Evidence
- [x] T042 Run `bun run check` with the database up and record deterministic verification and failure-path evidence under Evidence
- [x] T044 Prove CI-004 and CI-005 (manual, labeled): in a scratch change, make the reader commit the new position in its own transaction before calling the handler and run `packages/fact-log/test/integration/reader.test.ts` (CI-004); remove `for update` from the position query and run it again (CI-005); confirm each fails, restore `packages/fact-log/src/reader.ts`, confirm it passes, and record the failing output under Evidence
- [x] T045 [P] Update every doc this change leaves outdated, beyond T035 and T036: check `AGENTS.md`, `README.md`, `.opencode/skills/quatilo-verify/SKILL.md`, `docs/architecture/communication.md` and `packages/contracts/AGENTS.md`, and fix any text that no longer matches the fact log, `bun run db:recreate` or the full check needing the database
- [x] T043 After the pull request is opened, confirm in the `check` job's log on GitHub that every file in `packages/fact-log/test/integration/` ran and passed against the service, with none skipped, and record the link under Evidence

---

## Phase 8: Code rules (decided by Alan on 2026-12-03)

Phases 1 to 7 record the first design. Phases 8 and 9 supersede their file names, their test locations and their error handling: errors are values today, and the tests live where `docs/architecture/code.md` puts them; the plan's Acceptance Mapping lists the current tests.

**Purpose**: Redesign the package by the code rules: hexagonal with an isolated domain, ports as records of functions with a real adapter and an in-memory fake that pass one contract suite, no classes, decisions tested without infrastructure and integration tests only for the adapter (plan, "Decisions on the code rules"; research R13). What the spec promises does not change.

- [x] T051 Record the code rules in the spec's Clarifications and in SC-001 and FR-021, and update plan.md, research.md (R13), data-model.md, contracts/public-api.md and quickstart.md
- [x] T052 [P] Errors as functions and type guards, with no classes, in `packages/fact-log/src/domain/errors.ts` (`factWriteRefused`, `readerStopped`, `isFactWriteRefused`, `isReaderStopped`), with fast tests in `packages/fact-log/test/domain/errors.test.ts`
- [x] T053 [P] The pure write decision `decideWrite` (contract, fact type, duplicate ids in one call) and `duplicateRefusal` in `packages/fact-log/src/domain/write.ts`, with fast tests in `packages/fact-log/test/domain/write.test.ts`
- [x] T054 [P] The pure reader decisions `decideFact`, `decideHandlerFailure`, `decideNext` and `isReaderName` in `packages/fact-log/src/domain/reader.ts`, with fast tests in `packages/fact-log/test/domain/reader.test.ts`
- [x] T055 The ports `FactStore<Tx>` and `Clock` in `packages/fact-log/src/ports.ts`
- [x] T056 The real adapters in `packages/fact-log/src/adapters/`: `postgres-store.ts` (the SQL of `writeFacts` and the reader), `postgres-row.ts`, `postgres-errors.ts` and `system-clock.ts`; move the row and lost-connection tests to `packages/fact-log/test/adapters/`
- [x] T057 The fakes and the contract suites in `packages/fact-log/src/testing/` (`fake-store.ts`, `fake-clock.ts`, `fact-store-suite.ts`, `clock-suite.ts`, `fixtures.ts`), exported as `@quatilo/fact-log/testing`; run the suites on the fakes and the system clock in `packages/fact-log/test/contract/fakes.test.ts` and on PostgreSQL in `packages/fact-log/test/integration/postgres-store.test.ts`
- [x] T058 The application in `packages/fact-log/src/app/` (`writeFacts(store, tx, events)`, `createReader(store, clock, options)`) and the composition `createFactLog(sql)` in `packages/fact-log/src/main.ts`; move the writer and reader tests to `packages/fact-log/test/app/` with the fakes, and keep in `packages/fact-log/test/integration/` only what proves the adapter (`postgres-store`, `schema`, `concurrency`, `wake`)
- [x] T059 Prove CI-001 to CI-005 again by mutation where they now live, and the notification wake-up (manual, labeled): the write lock trigger and `for update` against the PostgreSQL contract cases, the triggers and the check against `schema.test.ts`, the reader's rule against `test/app/reader.test.ts`; record the outputs under Evidence
- [x] T060 When the `903-code-rules` pull request reaches `main`, run `bun run feature:sync` and make `packages/fact-log` pass its checks (no classes, direction of dependencies, folder responsibilities)
- [x] T061 [P] Describe the layout, the ports, the fakes and which tests need a database in `packages/fact-log/AGENTS.md`
- [x] T062 Run `bun run check` with the database up and record it under Evidence
- [x] T063 After the pull request is updated, confirm in the `check` job's log that the integration files ran and passed against the service, and record the link under Evidence

---

## Phase 9: Code rules checks (PR #19, constitution 1.2.2)

**Purpose**: Make the fact log pass `bun run lint` and `bun run architecture:check` and follow `docs/architecture/code.md`, which landed after Phase 8. What the spec promises does not change.

- [x] T066 Sync with `main` (PR #19) and run `bun run lint` and `bun run architecture:check`: 12 lint errors and 20 layout violations against Phase 8
- [x] T067 Make expected failures plain values: `FactWriteRefused` and `ReaderStopped` in `packages/fact-log/src/domain/errors.ts` with no `Error`, `Object.assign` or `instanceof`; `writeFacts` returns the refusal; `run()` resolves with a `ReaderStopped`; the store's `transaction` commits or rolls back by the work's answer, with `tx.rollback()` in `packages/fact-log/src/adapters/postgres-store.ts`
- [x] T068 Keep the domain from mutating values: `decideWrite` with `reduce` and spreads, `stoppedAt` with spreads, in `packages/fact-log/src/domain/`
- [x] T069 Keep only port types in `packages/fact-log/src/ports.ts`, moving `Appended`, `AppendResult` and `WrittenFact` to `packages/fact-log/src/domain/write.ts`
- [x] T070 Rename the fakes and suites to `<port>.fake.ts` and `<port>.contract.ts`, run them in `test/fact-store.contract.test.ts`, `test/clock.contract.test.ts`, `test/integration/fact-store.contract.test.ts` and `test/integration/clock.contract.test.ts`, and move the adapters' tests to `test/integration/`, so no fast test imports an adapter
- [x] T071 Remove `packages/fact-log/src/main.ts` and `createFactLog`, since a package without a command line has no composition point; make the integration tests use the adapter directly (`order.test.ts`, `schema.test.ts`, `concurrency.test.ts` with port-level readers) and drop `wake.test.ts`, whose real-notification timing the store contract now asserts (a wake within 1 s)
- [x] T072 Replace `instanceof Error` with `Error.isError` in `scripts/db-recreate.ts` and `packages/fact-log/test/integration/setup.ts`
- [x] T073 Prove CI-001 to CI-005 and the notification wake-up again by mutation where they now live, and record them under Evidence
- [x] T074 [P] Update spec Clarifications, plan.md, research.md R7, R9 and R13, data-model.md, contracts/public-api.md, quickstart.md and `packages/fact-log/AGENTS.md`
- [x] T075 Run `bun run check`, the code review of the `quatilo-review` skill, and confirm the pull request's `check` job, recording each under Evidence

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: no dependencies
- **Foundational (Phase 2)**: depends on Setup; blocks every story
- **US1 (Phase 3)**: depends on Foundational
- **US2 (Phase 4)**: depends on Foundational and on `writeFacts` (T020) to create facts in tests; T019 needs T027 to T029
- **US3 (Phase 5)**: depends on US2 (the reader) and T020
- **US4 (Phase 6)**: depends on Foundational only; `recreateDatabase` and the order are foundational (T007) because every integration test needs them
- **Polish (Phase 7)**: depends on all stories

### Within Each User Story

- Tests are written first and fail before the implementation
- Schema changes in one story (T021 to T023) touch the same file, so they run one after another

### Parallel Opportunities

- T003, T004 and T005 in Setup
- T008, T009, T011 and T012 in Foundational
- The test tasks of each story, which are separate files
- US4 can run alongside US1 to US3 once Foundational is done
- T035, T037, T038, T039 and T045 in Polish; T036 follows T035 (same test file); T043 runs last, after the pull request is opened

---

## Parallel Example: User Story 1

```bash
# Tests for User Story 1, together:
Task: "Fast tests for refusals before SQL in packages/fact-log/test/write.test.ts"
Task: "Schema integration tests in packages/fact-log/test/integration/schema.test.ts"
Task: "Write integration tests in packages/fact-log/test/integration/write.test.ts"
Task: "Lock order test in packages/fact-log/test/integration/order.test.ts"
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Setup and Foundational
2. User Story 1: ordered, immutable facts
3. Validate with the US1 integration tests and the proofs of CI-001 to CI-003

### Incremental Delivery

1. Setup and Foundational: the schema can be recreated
2. US1: writing in order (MVP)
3. US2: readers with positions
4. US3: wake-ups and polling
5. US4: the command
6. Polish: the decisions and How we work changes, the CI guard and `bun run check`

---

## Notes

- [P] tasks = different files, no dependencies
- Integration tests drop the `quatilo` schema of `DATABASE_URL`; there is no guard (spec, clarification 7)
- The development database is shared by every worktree: no task stops it, and integration runs go one at a time
- Commit only when authorized
- No change to `packages/contracts` or to `apps/`

## Evidence

Recorded during implementation (T024, T040 to T044).

### Artifact review (`/speckit.analyze`)

- Round 1 (openai/gpt-6.1-sol, claude-agent/sonnet): one in-scope high, the CI-005 test could pass without `for update` because a new position row blocks on its own insert; medium and low findings on handler network errors read as lost connections, `js-yaml` not stated as an existing dependency, a racy wake test, the time round trip and duplicate ids in one call. All were fixed as mechanical corrections in commit 57f4571. One low finding was rejected: `writeFacts` given a pool instead of a transaction is already refused by TypeScript (`Sql` has no `savepoint`), checked with `@ts-expect-error` and `bun run typecheck`. Three out-of-scope findings became T046 to T048.
- Round 2 (new sessions, same models): one in-scope high, the wake test did not prove the reader was waiting; medium and low findings on unlistening on every exit, a recreate that could hang on a leftover lock, the duplicate case in US1-6, an unmapped edge case, `.env` autoload in spawned commands and task order. All were fixed as mechanical corrections in commit 5b4d84b. Two out-of-scope findings became T049 and T050; a slow `stop()` while reconnecting was rejected, because the reader's wait ends on `stop()`.

### Critical invariants (T024, T044; manual, labeled)

Each behavior was broken in a scratch change, its test run, and the file restored with the test passing again.

#### CI-001 write lock removed

Broken (exit 1): error: expect(received).toContain(expected) | (fail) facts become visible in the order of their numbers > B waits for A's lock and gets a higher number after A commits [35.60ms] | error: expect(received).toBe(expected) | (fail) facts become visible in the order of their numbers > when A rolls back, B goes on with a higher number [18.89ms] | 0 pass | 2 fail

Restored (exit 0): 2 pass | 0 fail

#### CI-002 immutability triggers removed

Broken (exit 1): error: expect(received).toEqual(expected) | (fail) facts are never changed (US1-7, SC-005, CI-002) > update, delete and truncate are refused and change nothing [5.88ms] | 0 pass | 1 fail

Restored (exit 0): 1 pass | 0 fail

#### CI-003 approval check removed

Broken (exit 1): error: expect(received).toEqual(expected) | (fail) approvals come from people (US1-9, FR-006, CI-003) > a plan.approved by a component inserted directly is refused [2.80ms] | error: expect(received).toEqual(expected) | (fail) approvals come from people (US1-9, FR-006, CI-003) > a plan.approved by a agent-session inserted directly is refused [0.95ms] | 1 pass | 2 fail

Restored (exit 0): 3 pass | 0 fail

#### CI-004 a failed handling commits the position anyway

Broken (exit 1): error: expect(received).toBe(expected) | (fail) reading (US2) > a failing handler stops the reader with no retry and no stored effect (US2-3, CI-004) [33.00ms] | 0 pass | 1 fail

Restored (exit 0): 1 pass | 0 fail

#### CI-005 for update removed

Broken (exit 1): error: expect(received).toEqual(expected) | (fail) reading (US2) > a second instance of the same reader waits and never handles the same fact (US2-7, CI-005) [47.32ms] | (fail) (unnamed) [5001.84ms] | 0 pass | 2 fail

Restored (exit 0): 1 pass | 0 fail

#### US3-1 reader ignores notifications

Broken (exit 1): error: timed out after 1000 ms waiting for fact 2 within 1 s | (fail) a notification wakes a reader that polls once a minute (US3-1, SC-006) [1238.30ms] | 0 pass | 1 fail

Restored (exit 0): 1 pass | 0 fail

### Quickstart (T041)

```text
## step 1
Recreated the quatilo schema at 127.0.0.1:55432/quatilo
Recreated the quatilo schema at 127.0.0.1:55432/quatilo
DATABASE_URL is not set; copy .env.example to .env or export it
exit 1
Cannot recreate the database at 127.0.0.1:1/quatilo: connect ECONNREFUSED 127.0.0.1:1
exit 1
## step 2
 173 pass
 0 fail
Ran 173 tests across 19 files. [9.23s]
## step 3
 48 pass
 0 fail
Ran 48 tests across 9 files. [9.57s]
## step 4
   1  1 pass
   1  7 fail
   7 error: Cannot reach the database at 127.0.0.1:1/quatilo: connect ECONNREFUSED 127.0.0.1:1
   1 Ran 8 tests across 8 files. [88.00ms]
exit 1
```

Step 5 is the invariant proofs above, step 6 is T042 and step 7 is T040.

### Docs pages (T040; manual, labeled)

`bun run docs:check` passed. Screenshots of `/architecture/decisions.html` (the Repository item names `packages/fact-log`) and `/contributing/how-we-work.html` (the Development database paragraph names `bun run db:recreate` and says the full check needs the database) were reviewed at 1440×900; they stay outside Git, in `.openchamber/screenshots/`.

### Code review

- Round 1 (openai/gpt-6.1-sol, claude-agent/sonnet): one in-scope high, a lost connection on the first `listen` made `run()` reject instead of retrying (research R10), and one in-scope medium, an uppercase UUID lost its returned order number because PostgreSQL prints ids in lowercase. Both were fixed in `packages/fact-log/src/reader.ts` and `packages/fact-log/src/write.ts`, each with a test that fails without the fix. Out of scope, not new follow-ups: the advisory lock key and the immutability bypass repeat T048 and T047; a non-array `events` was rejected, since TypeScript types it `readonly unknown[]`.
- Round 2 (new sessions, same models): claude-agent/sonnet found nothing; openai/gpt-6.1-sol found two in-scope medium defects and no high. The default polling test accepted any default below 2 s, so `packages/fact-log/test/reader.test.ts` now checks the 1000 ms wait without a database, and fails with a default of 1 ms. The interruption tests did not cover both methods at both points that the plan claimed; `interruption.test.ts` now ends the pool at handler start and before commit too. No round 3, since none of these was high or a blocker; no follow-up left from the code review.

### Full check (T042)

`bun run check` with the shared development database up: exit 0; `test` ran 225 tests across 28 files with no failure and none skipped, including the integration files in `packages/fact-log/test/integration/` and `scripts/integration/`.

### CI (T043)

The `check` job of pull request #17 ran `bun run check` against its PostgreSQL service: 225 tests across 28 files, no failure and none skipped, including all seven files in `packages/fact-log/test/integration/` and `scripts/integration/db-recreate.test.ts`.

### Code rules redesign (T059, T062)

The sections above record the first design. After Phase 8, `src/reader.ts`, `src/write.ts`, `test/reader.test.ts` and the integration tests `write`, `reader` and `interruption` no longer exist: their cases moved to `test/app/`, `test/domain/` and the contract suite, and the CI link above belongs to the first design; T063 records the new one.

After the redesign, each critical invariant was broken again where it now lives, its test run and seen failing, and the file restored with the test passing (manual, labeled). The broken runs against PostgreSQL also show an "(unnamed)" failure: the pool closed while the broken case left a transaction open.

#### CI-001 write lock trigger removed (PostgreSQL adapter)

Broken (exit 1): error: expect(received).not.toEqual(expected) | (fail) facts become visible in the order of their numbers > B waits for A's lock and gets a higher number after A commits | error: expect(received).toBe(expected) | (fail) facts become visible in the order of their numbers > when A rolls back, B goes on with a higher number | 0 pass | 2 fail

Restored (exit 0): 2 pass | 0 fail

#### CI-002 immutability triggers removed (PostgreSQL adapter)

Broken (exit 1): error: expect(received).toEqual(expected) | (fail) facts are never changed (US1-7, SC-005, CI-002) > update, delete and truncate are refused and change nothing | 0 pass | 1 fail

Restored (exit 0): 1 pass | 0 fail

#### CI-003 approval check removed (PostgreSQL adapter)

Broken (exit 1): error: expect(received).toEqual(expected) | (fail) approvals come from people (US1-9, FR-006, CI-003) > a plan.approved by a component inserted directly is refused | error: expect(received).toEqual(expected) | (fail) approvals come from people (US1-9, FR-006, CI-003) > a plan.approved by a agent-session inserted directly is refused | 1 pass | 2 fail

Restored (exit 0): 3 pass | 0 fail

#### CI-004 a failed handling moves the position anyway (reader, fake store)

Broken (exit 1): (fail) reading (US2) > a failing handler stops the reader, once, with its work and the position rolled back (US2-3, CI-004) | 0 pass | 1 fail

Restored (exit 0): 1 pass | 0 fail

#### CI-005 for update removed (PostgreSQL adapter)

Broken (exit 1): error: expect(received).toBe(expected) | (fail) fact store contract: PostgreSQL > a second transaction waits for a locked position (CI-005) | (fail) fact store contract: PostgreSQL > (unnamed) | error: write CONNECTION_CLOSED 127.0.0.1:55432 | 0 pass | 2 fail

Restored (exit 0): 1 pass | 0 fail

#### US3-1 reader ignores notifications (reader, fake store; not a CI)

Broken (exit 1): error: timed out: the fact | (fail) waking up (US3) > a notification ends the wait at once (US3-1) | 0 pass | 1 fail

Restored (exit 0): 1 pass | 0 fail

`bun run check` with the shared development database up: exit 0; `test` ran 270 tests across 30 files with no failure and none skipped (after the round 4 fixes). The fact log's fast tests (domain, application with the fakes, adapters' pure parts, and the fakes and system clock against their contract suites) ran 100 tests with no database.

### Code review after the redesign

- Round 3 (openai/gpt-6.1-sol, claude-agent/sonnet):
  - In scope, fixed:
    - high: the contract case for the write lock was timed, not the deterministic SC-003 proof, so `integration/order.test.ts` is back, synchronized on the lock wait, and CI-001's mutation proof runs against it;
    - high: no test covered a commit whose answer is lost, so `test/app/reader.test.ts` now checks that the fact is not handled again;
    - medium: the fake accepted an id repeated in one append, so it now refuses it, with a contract case that runs on both stores;
    - low: `docs.test.ts` now checks the two other sentences of FR-024, and stale references in plan.md, research.md, the suite's comment and this file are corrected.
  - In scope, partly rejected (medium, claude-agent/sonnet): a reader's reconnect and polling-only wake-up against PostgreSQL. By the code rules they are application logic, tested with the fakes; the adapter's part is proven against PostgreSQL by the contract suite, which now also checks that a live transaction is alive. No end-to-end reader test was added.
  - Out of scope: T046 to T050 again; `CONNECTION_ENDED` is not a lost connection, as designed (a new reader is started); lock order with handlers that write facts became T064.
- The full check after the fixes is recorded in T062's line above, rerun after them.
- Round 4 (new sessions, same models), the one extra round: no blocker or high, so no further round.
  - In scope, fixed:
    - medium (openai/gpt-6.1-sol): the UTC-with-microseconds read form was asserted on SQL of the test, not on the adapter, so `schema.test.ts` now reads it through `postgresFactStore` and fails when the format loses microseconds;
    - medium (claude-agent/sonnet): the lockless branch of the first order test now asserts the forbidden visibility outright;
    - low: a failure to move the position after a handler swallowed its own SQL error now stops the reader as `handler-failed` (FR-016), with a test; `schema.test.ts` checks the reader positions' constraints and default; quickstart step 5 runs `order.test.ts`; data-model.md and public-api.md say the store's `append` sends the notification; T009, T011 and T015 point to their new places.
  - Rejected (low, claude-agent/sonnet): narrowing class `08` to an allowlist; PostgreSQL ends the connection after a `08P01` protocol violation, so it is a lost connection.
  - Out of scope: T065 (`pollIntervalMs` not validated); T047 again.

### CI after the redesign (T063)

The `check` job of pull request #17 at commit 25c1783 ran `bun run check` against its PostgreSQL service: 270 tests across 30 files, no failure and none skipped, including the five files in `packages/fact-log/test/integration/` and `scripts/integration/db-recreate.test.ts`.

### Code rules checks (Phase 9)

After syncing with PR #19, `bun run lint` found 12 errors and `bun run architecture:check` 20 violations in the fact log, `scripts/db-recreate.ts` and the integration setup; after T067 to T072 both pass. Each critical invariant was broken again where it now lives (manual, labeled):

#### CI-001 write lock trigger removed (PostgreSQL adapter), Phase 9

Broken (exit 1): error: expect(received).not.toEqual(expected) | (fail) facts become visible in the order of their numbers > B waits for A's lock and gets a higher number after A commits | error: expect(received).toBe(expected) | (fail) facts become visible in the order of their numbers > when A rolls back, B goes on with a higher number | 0 pass | 2 fail

Restored (exit 0): 2 pass | 0 fail

#### CI-002 immutability triggers removed (PostgreSQL adapter), Phase 9

Broken (exit 1): error: expect(received).toEqual(expected) | (fail) facts are never changed (US1-7, SC-005, CI-002) > update, delete and truncate are refused and change nothing | 0 pass | 1 fail

Restored (exit 0): 1 pass | 0 fail

#### CI-003 approval check removed (PostgreSQL adapter), Phase 9

Broken (exit 1): error: expect(received).toEqual(expected) | (fail) approvals come from people (US1-9, FR-006, CI-003) > a plan.approved by a component inserted directly is refused | error: expect(received).toEqual(expected) | (fail) approvals come from people (US1-9, FR-006, CI-003) > a plan.approved by a agent-session inserted directly is refused | 1 pass | 2 fail

Restored (exit 0): 3 pass | 0 fail

#### CI-004 a failed handling moves the position anyway (reader, fake store), Phase 9

Broken (exit 1): error: expect(received).toEqual(expected) | (fail) reading (US2) > a failing handler stops the reader, once, with its work and the position rolled back (US2-3, CI-004) | 0 pass | 1 fail

Restored (exit 0): 1 pass | 0 fail

#### CI-005 for update removed (PostgreSQL adapter), Phase 9

Broken (exit 1): error: expect(received).toBe(expected) | (fail) fact store contract: PostgreSQL > a second transaction waits for a locked position (CI-005) | (fail) fact store contract: PostgreSQL > (unnamed) | error: write CONNECTION_CLOSED 127.0.0.1:55432 | 0 pass | 2 fail

Restored (exit 0): 1 pass | 0 fail

#### US3-1 reader ignores notifications (reader, fake store; not a CI), Phase 9

Broken (exit 1): error: timed out: the fact | (fail) waking up (US3) > a notification ends the wait at once (US3-1) | 0 pass | 1 fail

Restored (exit 0): 1 pass | 0 fail

`bun run check` with the shared development database up: exit 0, with `lint` and `architecture:check`; `test` ran 524 tests across 36 files with no failure and none skipped. The fact log's 77 fast tests need no database and import no adapter.

### Code review after the code rules (round 5)

- Round 5 (openai/gpt-6.1-sol, claude-agent/sonnet), on the diff from `main` at 04490c6: no blocker or high, so no further round.
  - In scope, fixed: the fake now reads the time back in UTC with microseconds, as PostgreSQL does, and the contract case asserts the exact string on both stores (medium); the spec's US3 independent test, SC-004 and SC-006 now say which part is proven with the fakes and which on PostgreSQL (medium); research R9 says `run()` resolves with a `ReaderStopped`, Phase 8 says Phases 1 to 7 record the first design, and `AGENTS.md` says when the schema is recreated (low).
  - Out of scope: T076 (U+0000 in a payload and the parameter limit throw instead of refusing) and T077 (a handler still running after its transaction failed as lost) are new; the rest repeats T046 to T048 and T065.
- `bun run check` after the fixes: exit 0, 524 tests across 36 files, no failure, none skipped. The `check` job of the pull request at the final commit is linked in its description (T075).

## Follow-ups from review

- [ ] T046 [follow-up] needs decision: the reader runs `insert … on conflict do nothing` on its position row on every poll, a write per idle poll per reader; a `select` first, inserting only when the row is missing, would avoid it, at specs/002-fact-log/research.md:71, raised by claude-agent/sonnet (artifact review, round 1); a performance change the spec does not ask for
- [x] T047 [follow-up] needs decision: the immutability triggers can be bypassed by a superuser, by `session_replication_role = replica` or by dropping them, at specs/002-fact-log/data-model.md:98, raised by claude-agent/sonnet (artifact review, round 1); hardening that needs a database user per component, planned in docs/architecture/decisions.md for a later feature. Resolved by spec 007: components connect as roles that are neither owner nor superuser, so they cannot drop the triggers or change `session_replication_role`; a superuser still can, as the item says.
- [ ] T048 [follow-up] needs decision: `hashtextextended('quatilo.facts', 0)` could in theory collide with another advisory lock key in the same database; the two-key `pg_advisory_xact_lock(int, int)` form would avoid it, at specs/002-fact-log/data-model.md:31, raised by claude-agent/sonnet (artifact review, round 1); no other advisory lock exists today
- [ ] T049 [follow-up] needs decision: the `select 1` probe that tells a handler's network error from a lost transaction has no timeout of its own on a half-dead connection, at specs/002-fact-log/research.md:85, raised by claude-agent/sonnet (artifact review, round 2); a timeout is a new setting
- [ ] T064 [follow-up] needs decision: a handler that writes facts takes the write lock while it holds its reader's position lock, so a later writer that locks a reader position after writing facts could deadlock; nothing does this yet, and it needs a lock-order rule for later features, at packages/fact-log/src/app/reader.ts:95, raised by claude-agent/sonnet (code review, round 3)
- [ ] T065 [follow-up] needs decision: `pollIntervalMs` is not validated, so 0, a negative value or NaN makes the reader loop with a write per iteration, at packages/fact-log/src/app/reader.ts:48, raised by claude-agent/sonnet (code review, round 4); validating options is hardening the spec does not ask for
- [ ] T076 [follow-up] needs decision: a payload string with U+0000, which the contract accepts and jsonb refuses, and a call larger than PostgreSQL's parameter limit throw a raw error from `append` instead of returning a `FactWriteRefused`, at packages/fact-log/src/adapters/postgres-store.ts:27, raised by claude-agent/sonnet (code review, round 5); a new refusal category the spec does not ask for
- [ ] T077 [follow-up] needs decision: when a lost connection makes the transaction fail while a handler still runs, the next step can start while the old handler's effects outside the transaction still run, at packages/fact-log/src/app/reader.ts:140, raised by claude-agent/sonnet (code review, round 5); waiting for the handler needs a mechanism the spec does not ask for
- [ ] T050 [follow-up] needs decision: reader names have no per-component prefix, so two components could pick the same name and share a position, at specs/002-fact-log/data-model.md:51, raised by claude-agent/sonnet (artifact review, round 2); a naming rule the spec does not ask for
