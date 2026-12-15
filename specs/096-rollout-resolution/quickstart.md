# Verify held rollout resolution

1. Run `bun run check`.
2. Run `bun run test:integration apps/orchestrator/test/integration/orchestrator.e2e.test.ts --test-name-pattern 'rollout gate.*(absent|external)|Pilot resolution'`. The fixture must observe an unresolved rollout hold blocking archive, then an acknowledged resolution permitting archive. The GitHub stand-in and launch fact log must record no new merge or admission from resolution. The suite uses disposable PostgreSQL and scripted code changes.
3. In the Studio web render test check that the existing action is present on a rollout hold and that its explanation says recording it ends the execution. Review affected site pages in the disposable browser.
4. See [invariant evidence](invariant-evidence.md) for the focused mutations.
