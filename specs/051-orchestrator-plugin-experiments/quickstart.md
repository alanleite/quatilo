# Validation guide

After the base PR is open, fetch and rebase this branch on it, install with `bun install`, and inspect the final host and kit before implementation. In an isolated worktree, run:

```sh
bun run check:fast
bun run check
bun run test:integration
```

Build the two installable simulation packages into a new, not-yet-existing directory:

```sh
bun scripts/build-experiment-plugins.ts /path/to/new-output
```

Copy either `experiment-disk` or `experiment-mock` into the workspace's
`node_modules`, declare it in `plugins/plugins.yaml` with capability `experiments`,
version 1 and variable `EXPERIMENTS_DIRECTORY`, and supply that variable with
an existing writable data directory outside the workspace. These packages do
not connect to a vendor. The directory must be an absolute path. If a provider
is killed while holding its disk lock, later calls hold until an operator
confirms that no provider is active and removes the lock directory.

The feature's shared suite must run against memory, disk and network-free mock,
including restart and conflicting operation scenarios. Host tests must show
holds or refusals for errors, timeout, absence, stale/future/unknown and
malformed or mismatched responses. Record timings, mutation proofs, review
results and integration evidence in the PR.

Mutation checks: removing assignment membership validation made
`apps/orchestrator/test/capability-plugins.test.ts` fail with `ok` instead of
`hold` (CI-001). Making the experiment history guard always permit configuration
made `apps/orchestrator/test/experiment-guard.test.ts` fail (CI-002). Both
changes were restored. These mutations do not prove crash-safe history storage;
that limitation is recorded as T022. The mutations were applied and restored
manually; the foundation's mutation script does not run these checks.
