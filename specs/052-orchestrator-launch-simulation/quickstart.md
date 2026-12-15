# Validation: simulated launch

Run `bun scripts/test-database.ts --queue bun test apps/orchestrator/test/integration/launch-scenarios.test.ts` with Docker available. This runs the original spec 052 scenarios and prints the ordered persisted facts, outcomes and replay decisions. It uses simulated providers, approvals and people and its own disposable PostgreSQL container. `bun run launch:simulation` now exercises the managed controller from an approved `rollout.json`. The synthetic check remains independent of Docker.

Run `bun run check:fast`, `bun run check`, `bun run test:integration` and the scenario command. Record actual timings, traces and mutation-check results in the PR. Run the shared capability suites on the implementations from their own PRs; this PR does not substitute its end-to-end scenarios for those suites.

The command exercises the local disk providers through the subprocess host. It
does not prove a real deployment or notification.

## Invariant mutation checks

- CI-001: temporarily returning `advance` for a null metric made
  `bun test apps/orchestrator/test/launch.test.ts` fail twice: the missing
  metric advanced to `flag:100`, and `decideMetric` returned `advance` instead
  of `hold`.
- CI-002: temporarily dispatching the original operation for an existing intent
  made `bun test apps/orchestrator/test/launch-app.test.ts` fail: the recovery
  test observed `deploy` instead of `observe`.
- After restoring both guards,
  `bun test apps/orchestrator/test/launch.test.ts apps/orchestrator/test/launch-app.test.ts`
  passed: 15 tests, 0 failures.
- Review repair, breach priority: disabling the breach scan made
  `bun test apps/orchestrator/test/launch.test.ts` fail, including the case
  where a stale earlier stage hid a later breach.
- Review repair, exposure window: disabling the three exposure-window checks
  made `bun test apps/orchestrator/test/launch-scenarios.test.ts` fail because
  the pre-exposure scenario finished instead of holding.
- Review repair, controller lock: removing the PostgreSQL transaction lock
  made the original spec 052 scenario command fail: another transaction acquired the same
  lock (`true` instead of `false`). The transaction lock was restored.
- T036: making the latest-intent gate block protective actions made
  `bun test apps/orchestrator/test/launch-scenarios.test.ts` fail because the
  alert was not sent. Removing the hold gate for advancing actions made the
  same command fail because deploy was sent after a hold. Both guards were
  restored; the test also covers flag disable and rollback after a hold.
