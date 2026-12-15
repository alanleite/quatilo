# Verify stopped-execution resolution

Run `bun run check:fast`, `bun run check` and the relevant integration tests
through `bun run test:integration` with the shared integration lock held.
Use the disposable browser pool to review the changed Studio screens and site
pages. Tests use disposable PostgreSQL and synthetic responses.
