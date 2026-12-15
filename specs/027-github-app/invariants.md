# Critical invariant evidence

The following deliberate mutations were made only in the feature worktree on 2026-12-09, tested, then restored.

- **CI-001, session isolation**: bypassed the workspace `.env` exclusion in `apps/runner/src/adapters/disk-run-folders.ts`. `bun run test apps/runner/test/integration/run-as-user.test.ts` failed because the container could see `.env` (expected exit status 0, got 1). The test also planted a private-key sentinel outside the mounts. Separately, bypassing the Orchestrator's key-path check made `github-app-key.test.ts` fail when a key inside the workspace was accepted. Both checks were restored.
- **CI-002, no fallback**: removed the mixed-mode refusal in `apps/orchestrator/src/domain/github-auth.ts`. `bun run test:fast apps/orchestrator/test/domain/github-auth.test.ts` failed because a configuration with both App and PAT was accepted as App mode. The refusal was restored.
- **CI-003, no blind replay**: added a second request after a simulated 502 in `apps/orchestrator/src/adapters/github-code-host.ts`. `bun run test apps/orchestrator/test/integration/code-host.contract.test.ts` failed because the merge stand-in saw two requests instead of one. The extra request was removed.

After restoration, `bun run test apps/runner/test/integration/run-as-user.test.ts apps/orchestrator/test/integration/code-host.contract.test.ts apps/orchestrator/test/integration/github-app-key.test.ts` passed 24 tests, and `bun run test:fast apps/orchestrator/test/domain/github-auth.test.ts` passed. These checks do not replace a real GitHub App proof.
