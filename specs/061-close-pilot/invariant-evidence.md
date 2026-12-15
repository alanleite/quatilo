# Resolution invariant evidence

CI-001 requires authorization and at most one unacknowledged request. On
2026-12-15, synthetic mutations were applied in memory to a transpiled copy of
`apps/studio/src/domain/resolution.ts`, without changing the worktree:

- Removing the role intersection admitted a caller with no roles; the original
  decision returned `role-required`.
- Removing the outstanding-request check admitted a second request; the
  original decision returned `execution-run-going`.
- Removing the Orchestrator's person, current-role and stopped-state checks
  admitted a component actor, a caller without a current restart role and a
  going run respectively; the original decision rejected each request.

`apps/studio/test/domain/resolution.test.ts` asserts both refusals, and
`apps/studio/test/app/resolution.test.ts` additionally races two requests
through the locked API transaction. The PostgreSQL integration test repeats
that race with the real Studio process and disposable database.
`apps/orchestrator/test/domain/resolution.test.ts` asserts the Orchestrator's
checks independently, including mismatched identities and terminal runs.
