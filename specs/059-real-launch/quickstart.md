# Quickstart: Launch capability evidence

This slice does not start a real launch. From the repository root, run the focused synthetic tests:

```sh
bun test ./packages/contracts/test/launch-capabilities.test.ts ./packages/orchestrator-plugin-flags/test/flags.contract.test.ts ./packages/orchestrator-plugin-flags-mock/test/flags.contract.test.ts ./apps/orchestrator/test/capability-plugins-launch.test.ts ./apps/orchestrator/test/experiment-simulation.test.ts ./apps/orchestrator/test/experiment-simulator.contract.test.ts ./apps/orchestrator/test/metrics-scenario.test.ts ./test/experiment-flag-target.test.ts
```

Run the focused disk and hosted-provider contract tests on disposable folders:

```sh
bun test ./packages/orchestrator-plugin-flags/test/integration/flags-disk.contract.test.ts ./packages/orchestrator-plugin-flags-mock/test/integration/flags-mock.contract.test.ts ./apps/orchestrator/test/integration/experiment-simulator.contract.test.ts ./apps/orchestrator/test/integration/metrics-provider.contract.test.ts ./apps/orchestrator/test/integration/capability-plugins.contract.test.ts
```

These tests cover inventory evidence; fixed unequal splits, stable assignment and target identity; group and service-wide observations, zero, samples and anomaly evidence; uncertain, stale and malformed answers; and legacy simulations. They use simulated providers and do not prove real vendor or application behavior.

For the delivery gate also run `bun run contracts:check`, `bun run check:fast` and `bun run check`. Run `bun run test:integration` serialized with `/private/tmp/quatilo-integration.lock`, with Docker available and no supplied database; it uses disposable PostgreSQL. Record actual commands and results separately rather than assuming these instructions mean they passed.

The later stacked controller slice owns the separately documented isolated Studio → execution → simulated merge → timed launch demonstration. No result of this slice claims a real application evaluated a flag.
