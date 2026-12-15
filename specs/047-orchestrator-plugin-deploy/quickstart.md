# Validation: Deploy capability

The base PR is open and this branch is rebased onto it. The commands below were run; their results are recorded under Verification.

```bash
bun run check:fast
bun run check
bun run test:integration
```

The fast tests exercise the common deploy suite against the fake. Integration runs the same suite against the mock and disk-backed provider, reopens disk state and checks process-level safety. Record exact test names, outcomes and timings in the PR, together with the invariant mutation proofs and screenshots of every changed documentation page. No real vendor, network or token is used.

For a local workspace, the operator places `@quatilo/deploy-plugin` in the workspace's `node_modules/@quatilo/deploy-plugin`, or also places `@quatilo/deploy-mock` there to select the offline mock. Declare the selected package in `plugins/plugins.yaml` with capability `deploy`, version `1`, and variables `[DEPLOY_STATE_DIR]`. Set `DEPLOY_STATE_DIR` to a dedicated writable directory outside the read-only workspace. The mock also needs the deploy-plugin package installed for the contract and validation, but keeps its own service state independently. The tests copy the packages into a disposable workspace; this is not proof of npm publication or compiled-bundle support.

## Invariant mutation evidence

- CI-001: in `apps/orchestrator/src/domain/capability-plugins.ts`, removing the `unknown` state check made `apps/orchestrator/test/deploy-plugin-safety.test.ts` fail because the result became `ok`. Restored immediately.
- CI-002: in `packages/deploy-plugin/src/domain/deploy.ts`, appending an effect on an identical action made `packages/deploy-plugin/test/deploy.test.ts` fail with length 2 rather than 1. Dropping the target match made the same test fail with `applied` rather than `unknown`. Restored immediately.

## Reviewed site captures

- `.openchamber/screenshots/orchestrator-independent.png`: capability plugins and independent Deploy simulation.
- `.openchamber/screenshots/build.png`: Orchestrator build status.

Both are locally saved, ignored screenshots of the built pages with their styles inlined for the isolated browser pool.

## Verification

- `bun run check:fast`: 2,651 tests passed in 11.2 s.
- `bun run check`: 2,651 tests passed in 18.3 s after review corrections, including documentation build and checks.
- `bun run test:integration` under the machine-wide integration lock: 608 tests across 95 files passed in 184.9 s, including the independent mock's post-review failure tests. Earlier runs under contention failed; a later serialized run passed.
- Direct focused suite: 24 tests passed across six files, including both installed providers and the host boundary.
