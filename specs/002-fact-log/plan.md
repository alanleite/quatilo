# Implementation Plan: Fact Log

**Git Branch**: `002-fact-log` | **Feature Directory**: `specs/002-fact-log` | **Date**: 2026-12-03 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `specs/002-fact-log/spec.md`

**Status**: Approved (2026-12-03)

## Summary

A new shared package, `packages/fact-log`, stores facts in PostgreSQL and lets components read them in order:

- **Code structure** (the code rules Alan decided on 2026-12-03, research R13): the pure decisions (deciding a write, deciding on the next fact, deciding what a handler failure means and what the reader does next) live in `src/domain/` and are tested without infrastructure. Storage and time are ports (`src/ports.ts`), records of functions; each has a real adapter in `src/adapters/` and an in-memory fake in `src/testing/`, and both pass one contract suite. `src/app/` runs the decisions against the ports; a component composes the real adapters in its own `main.ts`. No classes, and expected failures are values made by functions and recognized by type guards (`docs/architecture/code.md`).

- **Schema**: the package's SQL file, `packages/fact-log/sql/schema.sql`, creates the facts table and reader positions in the `quatilo` schema.
  - The facts table has one column per envelope field of spec 001 and the payload in `jsonb`. The database refuses updates, deletes, truncation, a duplicate id and a `plan.approved` whose actor is not a person.
  - A statement trigger takes one advisory lock before every insert into the facts table. Numbers are therefore drawn and committed in lock order, and facts become visible in the order of their numbers.
- **Writing**: writers validate the whole call with the contract, insert in the caller's transaction and send an empty `NOTIFY`, which PostgreSQL delivers only on commit. A refused call stores none of its facts; the rest of the caller's transaction is the caller's responsibility.
- **Reading**: readers handle one fact per transaction.
  - Each transaction locks the reader's position row, validates the fact again and converts it with the contract, calls the handler, and moves the position in the same transaction.
  - A refusal or a handler error stops the reader; a lost connection makes it continue from the stored position.
  - Readers wake on the notification and also poll every second by default.
- **Recreate command**: `bun run db:recreate`, repository tooling in `scripts/`, drops the `quatilo` schema and applies the SQL of every package in one fixed order; the fact log is the first package with SQL. A check fails when a package's SQL file is missing from the order.
- **Tests**:
  - Fast tests cover the domain, the application with the fakes, and the fakes against the contract suite.
  - Integration tests are only for the PostgreSQL adapter: the same contract suite against the repository's development PostgreSQL (shared by every worktree, one run at a time), the schema's triggers, check and indexes, concurrent writers and readers, a real notification, and the recreate command.
- **Docs**: the Repository item of `docs/architecture/decisions.md` names the new package, and the Development database paragraph of `docs/contributing/how-we-work.md` names `bun run db:recreate` and says the full check needs the database (decided at plan approval, FR-024).
- **CI**: the `check` job already has a PostgreSQL 17.6 service with `DATABASE_URL`, so `bun run check` runs the integration tests on GitHub with no workflow change. A fast test keeps the workflow's service in step with `docker-compose.yml`, and the first pull request's log is the evidence that the integration tests ran there.

The decisions are in `research.md`, and a scratch prototype against PostgreSQL 17.6 confirmed the lock, notification, row-lock and reconnect behavior.

## Technical Context

**Language/Version**: TypeScript and Bun 1.4.5 (see `docs/architecture/decisions.md`)

**Primary Dependencies**:

- `postgres` (postgres.js) 4.2.0, exact pin, Unlicense (research R2; the decision "Queries: SQL with postgres.js").
- `@quatilo/contracts`, a workspace dependency.
- `postgres` 4.2.0 also as a root dev dependency, for `scripts/db-recreate.ts` (research R11).
- Dev only: `@types/bun` 1.4.5, exact pin, MIT.
- No other new dependency. `scripts/ci.test.ts` reads the workflow with `js-yaml`, already a root dev dependency.

**Storage**: PostgreSQL 17.6 (the repository's `docker-compose.yml` and CI service), schema `quatilo`, tables `facts` and `reader_positions` (data-model.md).

**Testing**:

- Fast tests in `packages/fact-log/test/`, with no database.
- Integration tests in `packages/fact-log/test/integration/` and `scripts/integration/` against `DATABASE_URL`, which is `127.0.0.1:55432` locally via `bun run db:up` and the `check` job's service in CI.
- Locally, one development database serves every worktree: no test or command stops it, and integration runs go one at a time, a rule the harness keeps (decided at the check-up).
- The final gate is `bun run check`, which runs both. `check:fast` and the commit hook run only the fast tests.
- CI: `.github/workflows/check.yml` runs `bun run check` in the `check` job with a `postgres:17.6` service on port 5432 and `DATABASE_URL` pointing at it. It needs no change; `scripts/ci.test.ts` asserts that it keeps that service.

**Critical invariants** (spec CI-001 to CI-005; each proof breaks the behavior in a scratch change, runs the test, records the failure and restores it, tasks T024, T044 and T059). The SQL, the write lock, the triggers and the row lock are our logic in the adapter and are proven against the real PostgreSQL; the reader's rule is application logic and is proven with the fake:

- CI-001, write lock: `integration/order.test.ts` waits until writer B blocks on the advisory lock or its write returns, so it does not depend on timing; without the `facts_write_lock` trigger B returns while A is open, and a reader sees B's fact while A's lower one can still appear. The contract case "a second append waits for an open one" also covers the fake.
- CI-002, immutability: `integration/schema.test.ts` fails when the `facts_never_change` and `facts_never_truncate` triggers are removed.
- CI-003, approvals from people: `integration/schema.test.ts` fails when the `plan_approved_by_person` check is removed.
- CI-004, position with the handling: `test/app/reader.test.ts` fails when the reader moves the position after a failed handling; the contract case "a position moves only with its committed transaction" proves on PostgreSQL that a rolled-back position does not move.
- CI-005, one instance per fact: the contract case "a second transaction waits for a locked position" in `integration/fact-store.contract.test.ts` fails when `for update` is removed.

**Target Platform**: Bun 1.4.5 inside Studio, the Orchestrator and the Runner, on the company's infrastructure. The command and the tests run on engineers' machines and in CI (ubuntu-latest).

**Project Type**: Library (a workspace package) plus one command-line script.

**Performance Goals**: None beyond the spec:

- 8 writers × 200 facts with 4 readers complete within the concurrency test's 60-second timeout.
- A notification reaches a waiting reader within one second.

**Constraints**:

- Facts are never changed or deleted outside the recreate command.
- The lock is taken by the database, never skipped by a direct insert.
- No guard against the database `DATABASE_URL` names (clarification 7).
- No change to `packages/contracts`.

**Scale/Scope**: 2 tables, 3 triggers, 3 secondary indexes; the package exports the functions, ports and type guards listed in contracts/public-api.md, and no classes; 1 SQL file in the recreate order; 1 command in `scripts/`.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Result | Evidence |
|-----------|--------|----------|
| I. Platform, Not Methodology | Not applicable | Storage and delivery of facts; no flow or company process is coded. |
| II. AI Builds, People Decide | Pass (supports) | The database refuses a `plan.approved` fact whose actor is not a person (FR-006), in addition to the contract's rule. Which person may approve stays out of scope. |
| III. Only Approved Work Runs | Pass (supports) | Facts are never changed or deleted, so the record of what happened survives (FR-004). Enforcement at dispatch belongs to later features. |
| IV. Deterministic Validation; Unknown Is Not Success | Pass | Unknown types and versions stop the reader before the fact, and the position does not move past it. A handling failure stops the reader with no retry. A lost connection resumes from the stored position, never assuming an outcome. Every acceptance criterion maps to a test (Acceptance Mapping). Failure paths tested: rollback, refused write, duplicate, work type, update, delete and truncate, non-person approval, unknown fact, handler error, lost connection, unreachable database, missing `DATABASE_URL`. |
| V. Safe Effects in Production | Not applicable | Nothing runs in production. The recreate command destroys data, which is allowed only because the data is disposable before the first release (`docs/architecture/decisions.md`, spec Deployment Context). |
| VI. Isolated, Least-Access Agent Sessions | Not applicable | No agent session runs. |
| VII. Open, Vendor-Neutral and API-First | Pass | PostgreSQL and postgres.js (Unlicense) are open and compatible with Apache-2.0. Both are already decided in `docs/architecture/decisions.md`. |
| VIII. Evidence Over Claims | Pass | Evidence comes from the test and check output, locally and in the pull request's `check` job. Two steps are manual and labeled: the SC-003 mutation check, which drops the lock and records the failure, and the screenshots of `/architecture/decisions.html` and `/contributing/how-we-work.html`. The one timing-based test (SC-006) is labeled as such in research R12. |
| Code rules (constitution 1.2.2, `docs/architecture/code.md`) | Pass | `bun run lint` and `bun run architecture:check` pass; no classes; expected failures are values. |
| Development Workflow (1.2.2) | Pass | Critical invariants are listed with proof tasks; outdated docs are updated (T045); the `docs/architecture/decisions.md` amendment enters this pull request after plan approval, as the constitution allows. |
| IX. Simplicity and Small Steps | Pass | One new package, approved in clarification 1 with the decision amended in the same change. One runtime dependency, already decided. The database enforces only the rules the spec asks for (research R5). Each fact is handled in its own transaction, with no batching. The one test seam, `validate`, has no runtime cost (research R9). |

**Constraints**:

- **Owning components**: each component writes the facts of the types it owns, which the contract's owner check enforces, and reads through its own named readers. The package is shared code that belongs to no component and never calls one, and it owns its SQL file. The recreate command is repository tooling.
- **Vocabulary**: no new terms (clarification 8). "Reader" and "reader position" stay in the code.
- **Decisions**: the plan follows `docs/architecture/decisions.md` (PostgreSQL, events in PostgreSQL, fixed envelope, schema recreated until the first release, SQL with postgres.js, fast and integration suites). The Repository item is amended in this change (FR-023).
- **Technology and secrets**: no new cross-cutting technology. No secrets: the development credentials are the public ones of `.env.example`.

**Post-design re-check**: Pass, unchanged. No violations, so Complexity Tracking is empty.

## Project Structure

### Documentation (this feature)

```text
specs/002-fact-log/
├── spec.md
├── plan.md               # this file
├── research.md           # decisions R1–R13
├── data-model.md         # tables, triggers, indexes, notification, errors
├── quickstart.md         # validation guide
├── contracts/
│   └── public-api.md     # package exports and the db:recreate command
├── checklists/
│   └── requirements.md
└── tasks.md              # /speckit.tasks
```

### Source Code (repository root)

```text
packages/fact-log/
├── package.json          # @quatilo/fact-log; exports "." and "./testing"; postgres 4.2.0, @quatilo/contracts workspace:*; dev @types/bun 1.4.5
├── tsconfig.json         # include src and test
├── AGENTS.md             # the layout, its SQL, the shared database, DATABASE_URL, db:recreate, which tests need a database
├── sql/
│   └── schema.sql        # the fact log's part of the schema (data-model.md)
├── src/                  # the layout of docs/architecture/code.md
│   ├── domain/           # pure decisions and their types, no I/O, no clock, no mutation
│   │   ├── errors.ts     # FactWriteRefused, ReaderStopped as values, their functions and type guards
│   │   ├── write.ts      # decideWrite, duplicateRefusal; WrittenFact, Appended, AppendResult
│   │   └── reader.ts     # decideFact, decideHandlerFailure, decideNext, isReaderName; StoredFact
│   ├── ports.ts          # types only: FactStore<Tx> and Clock
│   ├── app/              # use cases: run the decisions against the ports
│   │   ├── write.ts      # writeFacts(store, tx, events)
│   │   └── reader.ts     # createReader(store, clock, options)
│   ├── adapters/         # the real edges
│   │   ├── postgres-store.ts   # postgresFactStore(sql): the SQL, the notification
│   │   ├── postgres-row.ts     # written event → row, row → read form
│   │   ├── postgres-errors.ts  # isLostConnection
│   │   └── system-clock.ts
│   ├── testing/          # exported as @quatilo/fact-log/testing
│   │   ├── fact-store.fake.ts       # createFakeFactStore
│   │   ├── fact-store.contract.ts   # the contract suite of FactStore
│   │   ├── clock.fake.ts            # createFakeClock
│   │   ├── clock.contract.ts        # the contract suite of Clock
│   │   ├── fixtures.ts
│   │   └── index.ts
│   └── index.ts          # public entry (contracts/public-api.md); no main.ts, since the package has no command line
└── test/
    ├── domain/                          # fast: decisions, errors
    ├── app/                             # fast: writeFacts and createReader with the fakes
    ├── fact-store.contract.test.ts      # fast: the suite on the fake store
    ├── clock.contract.test.ts           # fast: the suite on the fake clock
    ├── integration-suite.test.ts        # fast: the integration suite fails when the database is unreachable
    ├── docs.test.ts                     # fast: the decisions and How we work pages name the package and db:recreate
    └── integration/                     # the adapters only
        ├── setup.ts                     # connect or fail, recreate, helpers
        ├── fact-store.contract.test.ts  # the suite on PostgreSQL
        ├── clock.contract.test.ts       # the suite on the system clock
        ├── postgres-row.test.ts         # the row mapping
        ├── postgres-errors.test.ts      # lost-connection classification
        ├── schema.test.ts               # columns, triggers, check, indexes, reader positions, time in UTC
        ├── order.test.ts                # SC-003: the write lock, synchronized on the lock wait
        └── concurrency.test.ts          # SC-002: the store under concurrent writers and readers

scripts/database.ts       # new: databaseUrl(), describeTarget() without the password
scripts/db-recreate.ts    # new: schemaFiles order, checkSchemaFiles, recreateDatabase, the command
scripts/db-recreate.test.ts            # new, fast: order against the disk, messages, no password
scripts/integration/db-recreate.test.ts # new: recreate twice, catalog snapshot, empty database
package.json              # + db:recreate; + postgres 4.2.0 as a dev dependency
scripts/check.test.ts     # + the full check runs integration tests, the fast check skips them
scripts/ci.test.ts        # new: the check job has the PostgreSQL service the integration tests need
bun.lock                  # updated by bun install
docs/architecture/decisions.md         # Repository item names packages/fact-log (FR-023)
docs/contributing/how-we-work.md       # Development database paragraph: db:recreate exists, the full check needs the database (FR-024)
```

**Structure Decision**:

- **One new workspace**: `packages/fact-log`, next to `packages/contracts`, with its SQL in `sql/` and its code in `src/{domain, app, adapters, testing}` with `ports.ts` and `index.ts`, as `docs/architecture/code.md` lays out (research R13). Its `domain/` holds the fact log's own decisions, not domain logic of a component, so `docs/architecture/decisions.md`'s "no shared domain code" still holds. Each later package with tables does the same and appends its file to the order in `scripts/db-recreate.ts` (research R3, R11).
- **No changes elsewhere**: no app changes, since wiring the log into the components is out of scope, and no change to `packages/contracts`.
- **Root changes**: the recreate command and its connection helpers in `scripts/`, the script tests, the decisions page and the How we work page. `scripts/typecheck.ts` finds the new workspace by itself, so it does not change, and neither does the CI workflow.
- **Docs left outdated**: besides the two pages the spec names, the implementation checks `AGENTS.md`, `README.md`, the `quatilo-verify` skill and the architecture pages, and updates any that this change leaves outdated (constitution 1.2.1; task T045).

## Acceptance Mapping

"Contract" is the contract suite `src/testing/fact-store.contract.ts`, which runs on the fake (`test/fact-store.contract.test.ts`, fast) and on PostgreSQL (`test/integration/fact-store.contract.test.ts`).

| Spec item | Proven by |
|-----------|-----------|
| US1-1, FR-001, FR-002 | `integration/schema.test.ts`: a written `plan.approved` is stored with each envelope field in its column (catalog types checked), `payload` as `jsonb`, `order_number` assigned by the database; `adapters/postgres-row.test.ts` for the mapping; contract: numbers come from the store and facts read back in the read form |
| US1-2 | contract: a rolled-back append is never visible, and later numbers are higher |
| US1-3, SC-003, FR-010, CI-001 | `integration/order.test.ts`: B waits on `Lock/advisory` while A is open and gets a higher number after A commits or rolls back; without the lock B's fact becomes visible while A's can still appear; proven by mutation (T059). Contract: a second append waits for an open one, on the fake too |
| US1-4, SC-002, FR-018 | `integration/concurrency.test.ts`: 8 writers × 200 committed facts, plus rolled-back transactions, and 4 port-level readers (names `a`, `b` and two instances of `c`) that lock a position, read the next fact and move the position in one transaction. Each name handles every committed id exactly once in increasing order, no rolled-back id is ever seen, and an observer query never sees a new fact below one it already saw |
| US1-5, FR-009, FR-022 | `domain/write.test.ts`: each contract refusal, an approval produced by the Orchestrator or by an agent, and a `session.run` refuse the call; `app/write.test.ts`: a refused call never reaches the store |
| US1-6 | `app/write.test.ts` (fake): a refused call stores none of its facts even when the caller catches and commits; an earlier call is kept when the caller commits, and both are gone when the refusal goes through |
| US1-7, SC-005, FR-004, CI-002 | `integration/schema.test.ts`: `update`, `delete` and `truncate` fail with `P0001`, and the row is unchanged |
| US1-8, FR-003 | contract: an id already stored is reported and its transaction stores nothing; `domain/write.test.ts`: two events with the same id in one call; `app/write.test.ts`: the refusal names the id as the caller wrote it |
| US1-9, FR-006, CI-003 | `integration/schema.test.ts`: a direct insert of `plan.approved` by a `component` or an `agent-session` fails on `plan_approved_by_person` |
| FR-005 | `integration/schema.test.ts`: the three indexes, and each lookup uses its index |
| Edge case: time | contract: the instant is kept; `integration/schema.test.ts`: the read form is UTC with microseconds |
| US2-1, FR-013 | `app/reader.test.ts`: a new reader handles every fact from the first, in order; contract: a position starts at 0 |
| US2-2, FR-014 | `app/reader.test.ts`: after a restart only later facts are handled; contract: a position and the handler's own work commit together, or not at all |
| US2-3, FR-016, CI-004 | `app/reader.test.ts`: a failing handler stops the reader with `handler-failed`, once, with its work and the position rolled back; a handler's own network error stops it too; `domain/reader.test.ts`: `decideHandlerFailure` |
| US2-4, FR-015 | `app/reader.test.ts`: an unknown type and an unknown version stop the reader before the fact, reporting order, id, type, version and the refusal; `domain/reader.test.ts`: `decideFact` |
| US2-5 | `app/reader.test.ts` and `domain/reader.test.ts`: the handler gets the converted fact (research R9) |
| US2-6 | `app/reader.test.ts`: two names keep separate positions |
| US2-7, FR-018, CI-005 | contract: a second transaction waits for a locked position, proven against PostgreSQL by mutation (T059); `app/reader.test.ts`: a second instance waits and never handles the same fact |
| US2-8, SC-004 | `app/reader.test.ts`: a connection lost at handler start or before commit is retried after the poll interval from the stored position, no committed fact twice and none skipped, and a lost first `listen` is retried; contract: a lost connection fails the transaction as lost, stores nothing and is recognized by `isConnectionLost` on PostgreSQL |
| US3-1, SC-006 | contract on PostgreSQL: a listener wakes within 1 s of a commit; `app/reader.test.ts`: a notification ends the reader's wait at once, and fails when the reader ignores notifications (T059) |
| US3-2 | `app/reader.test.ts`: a fact with no notification is found on the next poll, not before |
| US3-3, FR-011 | contract: listeners wake after a commit that stored facts, never after a rollback, and stop after unlisten |
| US3-4 | `app/reader.test.ts`: a notification with no new fact handles nothing and waits again |
| Edge case: a notification during reading | `app/reader.test.ts` and `integration/concurrency.test.ts`: each fact is handled once |
| FR-017 | `app/reader.test.ts`: an idle reader waits 1000 ms by default, or the configured interval; `domain/reader.test.ts`: `decideNext` |
| FR-012 | `app/reader.test.ts` and `domain/reader.test.ts`: an empty name is refused |
| US4-1–3, SC-007, FR-019 | `scripts/integration/db-recreate.test.ts`: recreating twice gives no rows and the same catalog; an empty database gets the schema; a failing second file rolls back everything and names the file |
| US4-4, SC-007 (order) | `scripts/db-recreate.test.ts` (fast): the messages without `DATABASE_URL` and with an unreachable port, never the password; `checkSchemaFiles` names an unlisted and a missing file |
| SC-008, FR-020, FR-021 | `integration-suite.test.ts` (fast): the integration suite against an unreachable port fails naming it; `scripts/check.test.ts`: `test` runs `integration` directories and `test:fast` skips them |
| Ports and fakes (clarifications 13 and 14) | `test/fact-store.contract.test.ts` and `test/clock.contract.test.ts`: the fakes pass the same suites as PostgreSQL and the system clock in `test/integration/`; `bun run architecture:check` and `bun run lint` verify the layout and the rules |
| SC-001 | Each test asserts exact sets, orders, codes and categories, so removing the behavior fails it |
| SC-009, FR-023, FR-024 | `docs.test.ts` (fast); `bun run docs:check`; manual screenshots of `/architecture/decisions.html` and `/contributing/how-we-work.html` |
| FR-020 in CI | `scripts/ci.test.ts` (fast); the pull request's `check` log shows the integration files ran and passed |
| FR-007 | `sql/schema.sql` is the fact log's one SQL file, listed in `schemaFiles` |

## Decisions at plan approval

Alan approved the plan on 2026-12-03 with these decisions:

1. **postgres.js version**: 4.2.0 (research R2).
2. **Local `bun run check` needs the database**: the full check runs the integration tests, so locally it needs `bun run db:up` and a `.env` copied from `.env.example`, with no default URL. The commit hook stays fast and needs no database.
3. **Test seam in the reader**: the optional `validate` option (research R9); `packages/contracts` does not change.
4. **How we work**: the Development database paragraph of `docs/contributing/how-we-work.md` names `bun run db:recreate` and says the full check needs the database, in the same pull request (spec FR-024).

## Decisions at the check-up

Alan changed these before implementation (spec Clarifications, decided at the check-up):

1. **A refused call stores none of its facts**: `writeFacts` validates the whole call before any SQL; what the rest of the caller's transaction did is the caller's responsibility (research R7).
2. **One shared development database**: one database for every worktree, the compose project name fixed by the harness, no automatic `db:down`, integration tests one at a time. Each package owns its SQL, and `db:recreate` applies every package's SQL in a fixed order, the fact log first (research R3, R11).
3. **Vocabulary**: "version" stays, so the `artifact_version` column stays.

Implementation starts after harness batch 3 reaches `main` and the worktree is synchronized (task T001).

## Decisions on the code rules (2026-12-03)

Before the merge, Alan decided code rules that apply to this feature, now in `docs/architecture/code.md` (spec Clarifications, decided by Alan on 2026-12-03; research R13). The design changes without changing what the spec promises:

1. **Hexagonal, isolated domain**: the pure decisions are in `src/domain/`; storage and time are behind the `FactStore` and `Clock` ports, each with a real adapter and an in-memory fake that pass the same contract suite.
2. **Pure functions, explicit dependencies**: ports are records of functions, passed as parameters; a component composes `postgresFactStore(sql)` and `systemClock` in its own `main.ts`. No classes.
3. **Immutability**: a decision receives data and returns what to do; `src/app/` does it.
4. **Tests**: the logic is tested with the fakes, with no infrastructure; integration tests only prove the adapter: our SQL, the write lock, the triggers, the check and `for update`, including the proofs by mutation of the critical invariants.
5. **Deterministic scripts**: the checks of these rules came with the code rules page (`docs/architecture/code.md`, constitution 1.2.2); `bun run lint` and `bun run architecture:check` pass (task T060, Phase 9).
6. **Errors as values** (from `docs/architecture/code.md`): an expected failure is a plain value made by a function and recognized by a type guard; `throw` is only for defects. `writeFacts` returns a `FactWriteRefused` and the caller decides on its transaction, as the spec already says (US1-6); `run()` resolves with a `ReaderStopped`; the store's `transaction` rolls back when the work answers `commit: false`.

## Alignment with harness batch 3

Harness batch 3 (constitution 1.2.0, now 1.2.1 after the docs moved) changed the templates after this plan was approved. The artifacts follow it without a change of scope or design:

- The spec lists its critical invariants (CI-001 to CI-005), and each has a proof task (T024, T044).
- The spec no longer lists docs changes as out of scope: the feature updates every doc it leaves outdated (T045).
- `scripts/typecheck.ts` now type-checks every workspace it finds, so T003 only checks that the new package is found.
- `docs/architecture/decisions.md` now records that only Studio's database user may insert approval facts. That rule needs a database user per component and stays out of this feature's scope (spec, Out of Scope), as does who may emit an approval; FR-006 still refuses an approval whose actor is not a person.

## Complexity Tracking

No violations.
