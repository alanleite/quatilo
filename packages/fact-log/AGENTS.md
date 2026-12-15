# Fact log

- Stores facts in PostgreSQL and lets components read them in order; it belongs to no component and never calls one
- Follows `docs/architecture/code.md`: pure decisions in `src/domain/`; port types only in `src/ports.ts` (`FactStore`, `Clock`); use cases in `src/app/`; real adapters in `src/adapters/`; fakes and contract suites in `src/testing/<port>.fake.ts` and `<port>.contract.ts` (exported as `@quatilo/fact-log/testing`); the public entry in `src/index.ts`; no `main.ts`, since a component composes `postgresFactStore(sql)` and `systemClock` in its own
- A port change updates its adapter, its fake and its contract suite together; the suite runs on the fake in `test/<port>.contract.test.ts` and on the adapter in `test/integration/<port>.contract.test.ts`
- Expected failures are values: `writeFacts` returns a `FactWriteRefused`, `run()` resolves with a `ReaderStopped`, recognized by `isFactWriteRefused` and `isReaderStopped`; the store's `transaction` rolls back when the work answers `commit: false`; throw only for defects
- Write facts only with `writeFacts` inside the caller's transaction; read events through this package: `createReader` handles one fact per transaction, and the fact store provides ordered history reads for component use
- Own the fact log's tables in `sql/schema.sql`, with their grants and the row-level security that lets only `quatilo_studio` insert `version.approved`, next to the check that its actor is a person; the file is listed in `schemaFiles` of `scripts/db-prepare.ts`, and `bun run db:prepare` applies it inside the `quatilo` schema as its owner
- `sql/migrations/001-launch-decision.sql` extends the same Studio-only and person-actor rules to `launch.decision-requested` without changing the baseline
- Never change or delete a stored fact; the database refuses it, and no Quatilo command drops facts
- Synthetic tests in `test/` use the fakes and never import an adapter; `test/integration/` tests adapters against the database `bun run test:integration` starts and removes; test-only cleanup resets the disposable test schema
