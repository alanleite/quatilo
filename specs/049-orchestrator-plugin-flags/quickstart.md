# Validation

After this branch is rebased on the foundation PR:

1. Run `bun test packages/orchestrator-plugin-flags/test/flags.contract.test.ts packages/orchestrator-plugin-flags/test/integration/flags-disk.contract.test.ts packages/orchestrator-plugin-flags-mock/test/integration/flags-mock.contract.test.ts apps/orchestrator/test/integration/flags-plugins.test.ts`. The same suite runs against the fake, disk simulator and offline mock; the host tests also use separate processes.
2. Run `bun run check:fast`, `bun run check` and `bun run test:integration`; record the command output and budgets in the PR.
3. Run the invariant mutation proof added by this feature and record that each unmodified test passes and each temporary mutation fails.
4. Review screenshots of every changed site page using the browser pool.

Reviewed standalone site captures: `.openchamber/screenshots/orchestrator.png` and `.openchamber/screenshots/build.png`. They show the changed text with the built site's CSS; browser workers had no network.

After rebasing on foundation commit `96b49e4`, `bun run check` passed in 18.9 seconds, with 2,649 synthetic tests across 178 files. The serialized integration suite passed 597 tests across 95 files in 186.8 seconds. `bun scripts/prove-flags-invariants.ts` rejected the host's unsafe-output mutation and the repeated-effect mutations in both providers. An earlier concurrent integration run failed under resource contention and was rerun through the shared lock. The checks demonstrate only their tested scenarios.

The workspace selects `@quatilo/orchestrator-plugin-flags` and declares `QUATILO_FLAGS_STATE`, or selects `@quatilo/orchestrator-plugin-flags-mock` and declares `QUATILO_FLAGS_MOCK_STATE`. The operator supplies an absolute folder outside the workspace. The state folder is a simulation, not a production flag service. A crashed writer may leave a lock; an operator must verify no writer remains before clearing it. If a state file is lost, the provider treats it as an empty store and may accept an old operation identifier with different input.

Passing these checks proves simulated behavior only, not a real provider, app evaluation, persisted launch facts or an end-to-end launch.
