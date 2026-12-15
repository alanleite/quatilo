# Quickstart: Validate approved rollout

Run from the feature worktree. The commands below are validation instructions, not evidence that a command already passed.

1. Run the focused contract, Studio, Web and Orchestrator tests added for this feature using `bun test` and the paths listed in [tasks.md](tasks.md). They exercise an approved pair, legacy execution, invalid files, plugin failures, concurrent changes, multiple PRs, lost responses and external merge pending.
2. Run `bun run contracts:export` after changing facts and verify with `bun run contracts:check`; run `bun run check:fast` and `bun run check`.
3. With Docker available, pass the affected integration test paths to `bun run test:integration` before opening the PR, including `apps/orchestrator/test/integration/orchestrator.e2e.test.ts`. This creates disposable PostgreSQL and uses local stand-ins. Record the results and elapsed time. The merge queue runs the full suite once on the rebased head before merge, under `/private/tmp/quatilo-integration.lock`.
4. Capture and review each changed Studio Web screen and each changed documentation site page through the disposable browser pool. Record the actual screenshots and observed results.
5. For each critical invariant, temporarily disable its guard, run its focused test to prove failure, restore the guard and rerun the test. Record both outcomes.

No test reaches a real provider, a model, GitHub, Quatilo Prod or a pilot company's installation. The timed end-to-end launch demonstration belongs to the later controller slice.
