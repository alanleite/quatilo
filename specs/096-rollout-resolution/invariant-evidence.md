# Invariant evidence

- CI-001 current hold: Temporarily removed the comparison between the request's cause and the current hold. `bun test apps/orchestrator/test/app/rollout-races.test.ts --test-name-pattern 'evidence can clear a hold'` failed: the second hold was incorrectly `cancelled` instead of `stopped`. Restored the comparison.
- CI-001 terminal state: Temporarily changed the successful resolution state from `cancelled` to `going`. `bun test apps/orchestrator/test/app/rollout-races.test.ts --test-name-pattern 'acknowledgement wins'` failed: an in-flight healthy check let the run reach `finished` instead of staying `cancelled`. Restored the terminal state. The test explicitly verifies there is no merge call and no launch admission.
