# Validation

Run `bun run test apps/studio/test` for fast Studio tests and `bun run test apps/studio/test/integration` for the PostgreSQL contract suites. Run `bun run contracts:check` and `bun run check` as the complete gate, with the Runner credentials and model override requested for this work. Review screenshots of every changed documentation page.

The tests must cover null and generated titles, rename authorization, activity actor/time, rollback, concurrent generation and rename, flow validation and missing or ambiguous execution correlation.

## Invariant evidence

- CI-001: temporarily removing the person-override guard made `bun run test:fast apps/studio/test/app/artifact-title.test.ts` fail: expected `Mine`, received `Checkout is slow`. The guard was restored.
- CI-002: temporarily making the fake transaction commit after a thrown fact-write error made the same command fail: expected null, received `Mine`. Rollback behavior was restored.

`bun run check:fast` passed, including all workspace typechecks and the Studio web app's fast tests. The StudioStore and ArtifactEvents contracts passed on disposable PostgreSQL. `bun run docs:check` passed. The built Studio, Workspace and Build status pages were captured in isolated browsers with their CSS inlined and reviewed at `.openchamber/screenshots/`; the original captures are kept outside the repository.

Final full check after the review's test fixes: 2,929 tests passed in 240 files; 201.8 seconds, under the 480-second budget. The ledger counted 58 paid requests and marked two runs uncounted.
