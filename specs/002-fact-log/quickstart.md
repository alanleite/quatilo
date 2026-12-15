# Quickstart: Fact Log

How to validate the feature end to end. The API is in [contracts/public-api.md](./contracts/public-api.md) and the schema in [data-model.md](./data-model.md).

## Prerequisites

- Docker running (Colima on the pilot machine), Bun 1.4.5, `bun install` done in the worktree.
- The development PostgreSQL of the repository, on `127.0.0.1:55432`:

```bash
bun run db:up
cp .env.example .env   # DATABASE_URL=postgresql://quatilo:quatilo@127.0.0.1:55432/quatilo
```

This one database is shared by every worktree on the machine; do not stop it, and run integration tests one at a time. Running the tests or the recreate command drops the `quatilo` schema of that database. There is no guard against another `DATABASE_URL` (spec, clarification 7).

## 1. Recreate the database

```bash
bun run db:recreate
bun run db:recreate
```

Expected: both print `Recreated the quatilo schema at 127.0.0.1:55432/quatilo` and exit 0 (US4, SC-007).

```bash
DATABASE_URL= bun run db:recreate; echo "exit $?"
DATABASE_URL=postgresql://quatilo:quatilo@127.0.0.1:1/quatilo bun run db:recreate; echo "exit $?"
```

Expected: exit 1 with `DATABASE_URL is not set…`, then exit 1 with `Cannot recreate the database at 127.0.0.1:1/quatilo: …`, without the password (US4 scenario 4).

## 2. Fast tests, no database

```bash
bun run test:fast
```

Expected: the fact log's fast tests pass with `DATABASE_URL` unset too, for example with `.env` absent (FR-021). They cover the domain, the reader and the writer with the in-memory fakes, and the fakes against the same contract suites as the real adapters. Do not stop the shared database to check this.

## 3. Integration tests

```bash
bun test packages/fact-log/test/integration scripts/integration
```

Expected: every test passes. They prove the adapters only: the contract suites against PostgreSQL and the system clock, the row mapping, the schema, the lock order, concurrency, and the recreate command in `scripts/integration/`; the plan's Acceptance Mapping lists which test proves which item.

## 4. The suite fails without a database

```bash
DATABASE_URL=postgresql://quatilo:quatilo@127.0.0.1:1/quatilo bun test packages/fact-log/test/integration; echo "exit $?"
```

Expected: non-zero exit, each file failing in its setup with a message naming `127.0.0.1:1/quatilo`; no test is skipped (SC-008). A fast test asserts the same thing automatically.

## 5. Removing the lock breaks ordering (manual, labeled)

In a scratch change, comment out the `facts_write_lock` trigger in `packages/fact-log/sql/schema.sql` and run:

```bash
bun test packages/fact-log/test/integration/order.test.ts
```

Expected: the test fails, because writer B's write returns while writer A is still open and a reader sees B's fact while A's lower one can still appear; the test waits for B to block on the lock or return, so its result does not depend on timing. Restore the file and the case passes again (SC-003). The other critical invariants are proven the same way (tasks T024, T044, T059); record the outputs in `tasks.md`.

## 6. Full check

```bash
bun run check
```

Expected: exit 0, with the integration tests run by `test` (SC-008).

## 7. Decisions and How we work pages (manual, labeled)

```bash
bun run docs:check
```

Expected: passes; review screenshots of `/architecture/decisions.html`, whose Repository item names `packages/fact-log`, and of `/contributing/how-we-work.html`, whose Development database paragraph names `bun run db:recreate` (SC-009).
