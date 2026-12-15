# Validation: Alerts providers

After the foundation PR opens, rebase this branch on it, install dependencies with `bun install`, and complete implementation. Then:

```sh
bun run check:fast
bun run check
bun run test:integration
```

Expected: all pass within the project budgets; the same alerts behavior suite and foundation kit run on the memory fake, disk simulator, and no-network service mock. `bun scripts/prove-alerts-invariants.ts` verifies that deliberately accepting an unknown signal, ignoring a conflict in the fake, and repeating an effect on replay each fail their tests, then restores the code. It is not safe to run alongside another test process using the same worktree.

The providers are simulation-only. Their workspace declaration names either `alerts-disk-plugin` or `alerts-mock-plugin`, version 1, and the variables `ALERTS_PATH` and `ALERTS_TIME`. Install the matching package from `examples/` into the workspace's `node_modules`, create a separate writable directory outside the workspace for `ALERTS_PATH`, and set `ALERTS_TIME` to an ISO UTC timestamp. No message is delivered to a person. Restart the Orchestrator to change the configured time or provider.

The local service mock holds if a crash leaves its lock or an incomplete log; automatic recovery is not implemented.
