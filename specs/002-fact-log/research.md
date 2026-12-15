# Research: Fact Log

All decisions below follow `docs/architecture/decisions.md`, `.specify/memory/constitution.md` and the approved spec. The Technical Context of `plan.md` has no open items left.

The database behavior was checked with a throwaway prototype in a scratch directory outside the repository: `postgres@4.2.0` on Bun 1.4.5 against the development PostgreSQL 17.6 of `docker-compose.yml` (`127.0.0.1:55432`), in a temporary schema dropped at the end. What it ran and what it showed is cited as **Prototype** in each decision.

## R1. Package

- **Decision**: A new workspace package `packages/fact-log`, named `@quatilo/fact-log`, holds the fact log's SQL file, writing and reading. The recreate command is repository tooling in `scripts/` (R11), since it applies the SQL of every package. `docs/architecture/decisions.md`, item "Repository: monorepo", is amended in the same pull request to name it (FR-023).
- **Rationale**: Clarification 1. The three components need the same write lock, the same reader loop and the same schema; a copy per component could break the ordering guarantee in one of them. `packages/contracts` must stay free of storage (spec 001, FR-017).
- **Alternatives considered**: code in each component (rejected by clarification 1); code in `packages/contracts` (rejected: spec 001 forbids storage there).

## R2. Database client and version

- **Decision**: `postgres` (postgres.js) pinned to the exact version `4.2.0`, license Unlicense (public domain, compatible with Apache-2.0), as a dependency of `@quatilo/fact-log`. `@quatilo/contracts` is a workspace dependency. Dev only: `@types/bun` `1.4.5`, as in `packages/contracts`.
- **Rationale**: `docs/architecture/decisions.md` names postgres.js. 4.2.0 is the current `latest`. Its API is the one of 3.x; the changes that matter here are stricter transactions (a `COMMIT` answered with `ROLLBACK` rejects, a query after the transaction ended rejects) and parameter types decided by the server, which helps since every value here goes to a column of its own type. There is no 3.x code in the repository to migrate.
- **Risk**: 4.0.0 was published on 2026-10-29 and 4.2.0 on 2026-11-29, so the 4.x line is young. 3.4.10 is still maintained. See "Decisions at plan approval" in `plan.md`.
- **Prototype**: transactions, `listen`, `json`, terminated connections and recovery of the pool all worked on Bun with 4.2.0.
- **Alternatives considered**: `3.4.10` (mature, but the upgrade to 4.x would be work later); Bun's built-in SQL client (rejected by `docs/architecture/decisions.md`: portable libraries where a Bun-only API brings no measured gain).

## R3. Where Quatilo's objects live

- **Decision**: Every Quatilo object lives in the PostgreSQL schema `quatilo`. Each package that needs tables owns its SQL in a `sql/` directory of its own (decided at the check-up); the fact log's file is `packages/fact-log/sql/schema.sql`, which creates the tables, indexes, functions and triggers of the fact log inside `quatilo`.
- **Rationale**: Recreating means `drop schema if exists quatilo cascade`, `create schema quatilo` and every package's SQL in a fixed order, in one transaction (R11): every Quatilo object goes, nothing else in the database is touched, and the result is the same on an empty and a used database (FR-019, SC-007).
- **Later specs**: specs 003 and 004 add their own `sql/` files in their packages and append them to the order. A file may refer to objects created by a file earlier in the order, never later.
- **Alternatives considered**: tables in `public` with a list of objects to drop (rejected: the list drifts from the definition); one schema file for the whole repository (rejected at the check-up: each package owns its SQL).

## R4. Facts table

- **Decision**: One table `quatilo.facts` with one column per envelope field (data-model.md). The order number is `order_number bigint generated always as identity primary key`; the contract's field `order` maps to it, since `order` is a reserved word in SQL. Optional envelope fields are nullable columns and are left out of the event when null. `payload` is `jsonb`.
- **Time**: stored as `timestamptz`, which keeps the instant but not the offset it was written with, and keeps microseconds. It is read back as an ISO 8601 string in UTC with microseconds (`to_char(time at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`), which the contract's read form accepts. **Prototype**: `2026-12-03T12:00:05.123456-03:00` was read back as `2026-12-03T15:00:05.123456Z`. Order never comes from time (spec Edge Cases).
- **Order number on read**: postgres.js returns `bigint` as a string; the reader turns it into a number, and the contract's read validation refuses a number that is not a safe integer. **Prototype**: `order_number` came back as `"1"`.
- **Rationale**: FR-001 and FR-002; identity numbers may have gaps (clarification 5).

## R5. The database rules

- **Decision**:
  - `id uuid not null unique` (FR-003). A second write of the same id fails with `23505` on `facts_id_key`. **Prototype**: confirmed.
  - `constraint plan_approved_by_person check (type <> 'plan.approved' or actor_kind = 'person')` (FR-006, clarification 2). **Prototype**: an `agent-session` approval was refused with `23514 approved_by_person`.
  - A row trigger `before update or delete` and a statement trigger `before truncate` on `quatilo.facts` raise an error with SQLSTATE `P0001` (FR-004). **Prototype**: update, delete and truncate were each refused with `P0001`; `drop schema … cascade` still drops the table, which is how the recreate command works.
- **Rationale**: These are the only rules the spec asks the database to enforce. Producer, actor kind, version and payload shape stay with the contract, which already checks them before every write and after every read (Principle IX).
- **Alternatives considered**: revoking `update` and `delete` from a role (rejected: the development database and the tests use one user, the owner, whom privileges do not restrict). `docs/architecture/decisions.md` now plans a database user per component, so that only Studio's user inserts approval facts; that is the feature that records approvals, not this one (spec, Out of Scope).

## R6. Write lock

- **Decision**: A statement-level trigger `before insert on quatilo.facts` calls `pg_advisory_xact_lock(hashtextextended('quatilo.facts', 0))`. Every transaction that inserts facts, through the package or directly in SQL, takes that one lock before any row of the statement gets its number, and keeps it until the transaction ends.
- **Why visibility follows the numbers**: a writer takes the lock, then draws its numbers, then commits, and PostgreSQL releases transaction locks only after the commit is visible. The next writer therefore draws higher numbers and commits after the previous writer is visible. A reader whose snapshot sees a fact therefore also sees every fact with a lower number that was committed (FR-010).
- **Why the lock must come before the numbers**: if two waiting writers drew their numbers before waiting, the one with the higher number could get the lock first and commit while the lower one still waits, and a reader could skip the lower one.
- **Prototype**: while writer A held the lock with fact 1 uncommitted, writers B and C both waited on `Lock/advisory`, the identity sequence stayed at 1, and no fact was visible; after A committed, B and C got 2 and 3. So the statement trigger runs before the identity default is drawn.
- **Rationale**: Putting the lock in the database, not only in the package, means no insert can skip it. "Just before writing" holds because the trigger fires at the start of the insert statement. Writers validate every fact before inserting, so the lock is not held during validation.
- **Alternatives considered**: taking the lock in TypeScript before the insert (rejected: a direct SQL insert, such as the ones the tests use, would bypass it); `lock table quatilo.facts in exclusive mode` (rejected: it would also conflict with any row-locking query on facts that a later feature adds, while an advisory lock conflicts only with itself); serializable isolation (rejected: retries on conflict, and it does not order visibility).

## R7. Writing API

- **Decision**: `writeFacts(store, tx, events)` (with `store = postgresFactStore(sql)`, R13) takes a transaction the caller holds (`sql.begin`) and a list of events. The pure `decideWrite` validates every event with the contract's `validateEventForWrite` and checks that each type is a fact type and that no two events of the call share an id, before any SQL. Then the adapter's `append` runs one multi-row `insert … returning id, order_number` and one `select pg_notify('quatilo_facts', '')`. It returns the stored ids with their order numbers. A refused call returns a `FactWriteRefused` value and stores none of its facts (US1 scenario 6, decided at the check-up); nothing is thrown for it (R13).
- **Refusals**: the contract's refusal unchanged (four categories), `not-a-fact` for a work type such as `session.run`, and `duplicate` when the id is already stored. The writer learns from a duplicate that the fact was stored by an earlier write (US1 scenario 8).
- **What a refused call leaves**: the call is all or nothing. Contract and `not-a-fact` refusals are found while validating the whole list, before any SQL, so nothing of the call reaches the database and the caller's transaction is untouched. A duplicate is found by the one insert statement, which fails as a whole, so none of the call's facts is stored either; PostgreSQL then aborts the caller's transaction, as it does on any error. What the rest of the caller's transaction did, and whether it commits, is the caller's responsibility: `writeFacts` never commits, rolls back or opens a savepoint.
- **Rationale**: FR-008, FR-009, FR-011. A refusal is an expected failure, so it is a value the caller inspects with `isFactWriteRefused` before deciding to commit or roll back (`docs/architecture/code.md`, "Errors as values"); the contract's refusal object is kept intact inside it.
- **Alternatives considered**: `on conflict do nothing` (rejected: the writer must learn about the duplicate, and silently skipping one fact of several would split a call's facts); a savepoint around the insert so a duplicate leaves the caller's transaction usable (rejected: a mechanism the decision does not ask for, since the rest of the transaction is the caller's responsibility).

## R8. Notifications

- **Decision**: The writer sends `pg_notify('quatilo_facts', '')` in the same transaction as the insert. The payload is empty: readers never rely on it (US3 scenario 4). Readers listen with `sql.listen('quatilo_facts', …)`, which postgres.js keeps on a dedicated connection and re-establishes after a reconnect.
- **Prototype**: a notification sent in a rolled-back transaction was never delivered; two identical notifications in one committed transaction were delivered once, about 0.1 s after the commit.
- **Notify in the package, lock in the database**: a fact inserted directly in SQL takes the lock but wakes nobody. The tests use exactly that to prove that polling alone finds a fact whose notification never came (US3 scenario 2), with no test-only switch in the reader.
- **Alternatives considered**: an `after insert` statement trigger that notifies (rejected: the polling test would then need a switch that turns notifications off in the reader).

## R9. Reader

- **Decision**: `createReader(store, clock, { name, handle, pollIntervalMs = 1000 })` (with `postgresFactStore(sql)` and `systemClock`, R13) returns `{ run(), stop() }`; `run()` resolves with nothing after `stop()`, or with a `ReaderStopped` value. The SQL steps below are the PostgreSQL adapter's `lockPosition`, `nextFact` and `movePosition`; what to do with each fact, with a handler failure and between steps is decided by the pure `decideFact`, `decideHandlerFailure` and `decideNext`. Each fact is handled in its own transaction:
  1. `insert into quatilo.reader_positions (reader) values (name) on conflict do nothing`, so a new reader starts at 0, before the first fact (clarification 6).
  2. `select last_order … for update`: the position row stays locked until the transaction ends (clarification 3, FR-018).
  3. `select` the first fact with `order_number > last_order`. None: commit and wait.
  4. Validate it with the contract's `readEvent`, which also converts it to the current version. A refusal: roll back and stop (FR-015).
  5. `await handle(fact, tx)`. An error: roll back and stop, unless it is a lost connection (R10).
  6. `update … set last_order = order_number`, then commit.
- **Two instances**: the second instance blocks on the `for update` of step 2 and, once the first commits, reads the updated position, because under read committed a locked row is re-read after the wait. **Prototype**: the second instance saw the value the first one committed (5), not the one before.
- **Waiting**: when no fact is left, the reader waits for a notification or `pollIntervalMs`, whichever comes first, then goes back to step 1 (FR-017). A notification that arrives while the reader is working sets a flag, so it is not lost and never causes a fact to be handled twice.
- **Stopping**: `run()` unlistens in a `finally`, whether it resolves or rejects. `run()` resolves after `stop()` once the current transaction ends, and `stop()` also ends a wait for a notification or a reconnect at once, and resolves with a `ReaderStopped` value on a refusal or a handling failure, carrying the reason, the fact's order number, id, type and version, and the refusal or the error (FR-015, FR-016).
- **Validation in tests**: the production contracts have no older version of any type, so US2 scenario 5 cannot be shown with `readEvent` alone. `createReader` takes an optional `validate` function, `readEvent` by default. The test passes a validator that converts a stored version 1 payload to a different shape, and asserts that the handler gets the converted fact, not the stored row. The conversion itself is proven by spec 001's tests. Adding a registry API to `packages/contracts` is not needed, and the spec rules out changing it.
- **Alternatives considered**: several facts per transaction (rejected: a failure would roll back the whole batch, and one fact per transaction is what the spec describes); `skip locked` to let instances share work (rejected: the spec asks that the second instance wait, and facts must be handled in order).

## R10. Lost connections

- **Decision**: An error from postgres.js counts as a lost connection when its `code` is `CONNECTION_CLOSED`, `CONNECTION_DESTROYED` or `CONNECT_TIMEOUT`, its `errno` is a socket error such as `ECONNRESET` or `ECONNREFUSED`, or its SQLSTATE is in class `08` (connection exception) or is `57P01`, `57P02` or `57P03` (the server terminated or is not accepting the connection). Then the reader waits `pollIntervalMs` and goes back to step 1, so it re-reads its stored position. Any other error stops the reader (clarification 4). The same holds for the first `listen` when `run()` starts: a lost connection there is retried after `pollIntervalMs`.
- **Errors from the handler**: a handler may make its own network calls, whose socket errors look the same. So an error the handler throws counts as a lost connection only when the reader's transaction lost its connection too: the reader runs `select 1` on the transaction, and only if that also fails as a lost connection does it reconnect. Otherwise the error stops the reader as `handler-failed`, with no retry (FR-016).
- **Prototype**: `pg_terminate_backend` on the connection of an open transaction made the next query reject with `57P01` (`PostgresError`); the next query on the same pool worked on a new connection.
- **Unknown commit outcome**: if the connection is lost during the commit, the reader does not know whether the fact was handled. Re-reading the position settles it: handled and committed means the position moved.

## R11. Recreate command

- **Decision**: The command is repository tooling, `scripts/db-recreate.ts`, run by `bun run db:recreate`:
  - **The order**: one registry, `schemaFiles`, lists the SQL files of every package in the order they are applied, as `scripts/check.ts` lists the checks. Today it holds `packages/fact-log/sql/schema.sql` alone.
  - **The order matches the disk**: before connecting, the command finds every `.sql` file under `apps/*/sql/` and `packages/*/sql/` and exits 1 naming any file the registry does not list and any listed file that does not exist. A fast test asserts the same, so `bun run check` fails when a package adds SQL without adding it to the order (SC-007).
  - **Recreating**: `recreateDatabase(sql)` runs, in one transaction, `set local lock_timeout = '10s'` so a lock left by another session fails the recreate instead of hanging it, `drop schema if exists quatilo cascade`, `create schema quatilo` and each file in order through `sql.unsafe` (simple query protocol, several statements). A failing file rolls everything back and the error names the file.
  - **Messages**: the command reads `DATABASE_URL`. With none it exits 1 with `DATABASE_URL is not set; copy .env.example to .env or export it`. If the database cannot be reached within 5 seconds, or a file fails, it exits 1 naming the host, port and database and the error, never the password (FR-019).
  - **Connection helpers**: `databaseUrl()` and `describeTarget()` live in `scripts/database.ts`, used by the command and by every package's integration test setup.
  - **Dependency**: `postgres` 4.2.0 is also a root dev dependency, since the script imports it from `scripts/`.
- **No guard on the target**: clarification 7. The command and the tests drop the `quatilo` schema of whatever `DATABASE_URL` names.
- **Shared development database**: every worktree on the machine uses the same development database, with the compose project name fixed by the harness and no automatic `db:down` (decided at the check-up). Integration runs go one at a time, a rule the harness keeps; this feature adds no lock of its own between runs, and no test or command stops the database.
- **Alternatives considered**: `drop database` and `create database` (rejected: it needs a connection to another database and the right to create databases, and it would drop non-Quatilo objects); discovering the files and ordering them by name (rejected: the order between packages is a dependency, which a name hides); the command inside `packages/fact-log` (rejected: it applies other packages' SQL too).

## R13. Code structure (the code rules decided by Alan on 2026-12-03)

- **Decision**: the package follows the hexagonal layout of the code rules, with `src/domain/`, `src/app/`, `src/adapters/`, `src/testing/`, `src/ports.ts` and `src/index.ts`, as `docs/architecture/code.md` lays out:
  - **Domain** (`src/domain/`): pure functions with no I/O and no clock. `decideWrite` validates a call; `duplicateRefusal` names a duplicate as the caller wrote it; `decideFact` decides between idle, handle and stop; `decideHandlerFailure` decides between reconnecting and stopping; `decideNext` decides whether to step again, wait (wakeable or not) or end; `isReaderName`. Expected failures are plain values made by `factWriteRefused` and `readerStopped` and recognized by `isFactWriteRefused` and `isReaderStopped`; nothing is thrown for them, and there are no classes. Decisions build new values and never mutate their input.
  - **Ports** (`src/ports.ts`, types only): `FactStore<Tx>` (`transaction`, `append`, `lockPosition`, `nextFact`, `movePosition`, `isAlive`, `isConnectionLost`, `listen`) and `Clock` (`sleep(ms, cancel)`), records of functions. `Tx` is the store's transaction, which the caller also uses for its own work, so a handler's work commits with the position.
  - **Application** (`src/app/`): `writeFacts(store, tx, events)` and `createReader(store, clock, options)` run the decisions against the ports and return the expected failures as values. The store's `transaction` commits or rolls back by the work's answer (`commit: true` or `false`), so rolling back needs no exception; the PostgreSQL adapter calls postgres.js's `tx.rollback()`, which rolls back without throwing.
  - **Adapters** (`src/adapters/`): `postgresFactStore(sql)` holds the SQL of R5 to R10; `systemClock` uses timers.
  - **Fakes** (`src/testing/<port>.fake.ts`, exported as `@quatilo/fact-log/testing` for components' own tests): `createFakeFactStore()` keeps the adapter's promises in memory (one write lock until the transaction ends, a lock per position, visibility on commit, gaps after a rollback, a duplicate that aborts the transaction, uuids read back in lowercase, wake-ups after a commit that stored facts) and lets a test lose a connection; `createFakeClock()` moves only when a test advances it.
  - **Contract suites** (`src/testing/<port>.contract.ts`): the fake and PostgreSQL pass the same store suite, run by `test/fact-store.contract.test.ts` and `test/integration/fact-store.contract.test.ts`; the fake clock and the system clock pass the same clock suite the same way.
  - **Composition**: the package has no command line, so it has no `main.ts`; each component composes `postgresFactStore(sql)` and `systemClock` with the use cases in its own `main.ts`.
- **Tests**: the domain and the application are tested with the fakes, with no infrastructure; fast tests import no adapter. Integration tests are only for the adapters: the contract suites on PostgreSQL and the system clock, the row mapping and the lost-connection classification, the triggers, the check, the indexes and the reader positions (`schema.test.ts`), the deterministic lock test (`order.test.ts`), the store under concurrent writers and port-level readers (`concurrency.test.ts`), and the recreate command. They prove our SQL, the write lock, the triggers and `for update`, never PostgreSQL itself.
- **Prototype**: postgres.js rejects `sql.begin` as soon as the connection is terminated, while the work still runs, so the contract case for a lost connection waits for the work before it asserts.
- **Rationale**: Alan's rule: test the decisions without infrastructure; test our SQL and adapters against PostgreSQL, not whether PostgreSQL works.
- **Alternatives considered**: keeping the reader's tests against PostgreSQL (rejected by the rule: their logic needs no database, and the contract suite already proves what the adapter does); time through `setTimeout` in the reader (rejected: the clock is an edge, and the fake clock makes the poll interval and the waits deterministic).

## R12. Tests

- **Decision**: Fast tests in `packages/fact-log/test/` need no database: mapping between events and rows, refusals that happen before any SQL, classification of lost connections, and that the integration suite fails when the database is unreachable. The recreate command's fast tests are in `scripts/db-recreate.test.ts`: the order against the disk, and the messages with no database and with an unreachable one. Integration tests in `packages/fact-log/test/integration/` and `scripts/integration/` use `DATABASE_URL`, recreate the whole Quatilo schema in `beforeAll` with `recreateDatabase` from `scripts/db-recreate.ts`, and fail in `beforeAll` with a clear message when the database cannot be reached: they never skip (FR-020).
- **Determinism**:
  - The lock test (SC-003, `integration/order.test.ts`) waits for one of two definite states, the second writer waiting on `Lock/advisory` in `pg_stat_activity` or its insert returning, so its result does not depend on timing. The contract suite also checks that a second append and a second position lock stay pending while the first transaction is open, which the fake must keep too.
  - The concurrency test (SC-002) checks exact sets and orders, whatever the interleaving.
  - Only the wake-up test (SC-006) measures time, with bounds of one second and one minute far apart.
- **Mutation check**: SC-003 asks that removing the lock makes the test fail. The implementation drops the trigger in a scratch change, runs the test, records the failure output in the tasks' evidence, and restores it. This is a manual check, labeled as such (Principle VIII).
- **Timeouts**: integration tests that run many transactions set their own timeout (60 seconds for the concurrency test) instead of Bun's default of 5 seconds.
- **Where the tests run**: `bun run test`, and so `bun run check`, runs them locally against `127.0.0.1:55432` and in CI against the service of the `check` job. `bun run test:fast`, run by the commit hook, skips `integration` directories.
