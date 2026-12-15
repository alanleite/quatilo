# Content store

- Keeps content once by hash in PostgreSQL, `quatilo.contents` (docs/architecture/artifacts.md); it belongs to no component and never calls one
- The Runner writes the content a session produced; Studio reads content and writes attached library content in its artifact transaction
- Follows `docs/architecture/code.md`: the result types in `src/domain/content.ts`; the `ContentStore` port in `src/ports.ts`; the PostgreSQL adapter in `src/adapters/`; the fake and the contract suite in `src/testing/` (exported as `@quatilo/content-store/testing`); no `main.ts`
- Owns `sql/schema.sql` and its ordered migrations, listed in `scripts/db-prepare.ts` after the work queue's; the Runner and Studio database users insert and read content
- Synthetic tests in `test/` use the fake; `test/integration/` runs the contract suite against the test run's own database (`bun run test:integration`)
