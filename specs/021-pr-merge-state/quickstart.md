# Validation

Run `bun run test apps/orchestrator/test` for the Orchestrator tests, then `bun run check` with the repository's documented test prerequisites. Check adapter requests contain pull and status reads, never check-runs; test all mapped states and failure paths. Verify critical invariant tests fail under temporary mutation and restore. Review changed site pages in the disposable browser pool. Do not use staging or real test repositories.

## Evidence

- CI-001: replacing the aggregate-state block with `false` made `code-host.contract.test.ts` fail on `unknown` with `blocked: false`; the guard was restored.
- CI-002: disabling the approval refusal made `merge.test.ts` request a merge instead of none; replacing the merge's observed head with an empty SHA made the adapter contract's correct-head merge fail. Both mutations were restored.
- The changed Architecture and Build status pages were captured from the built HTML with inline CSS in an isolated disposable browser and visually reviewed. The standalone capture does not exercise site navigation.
