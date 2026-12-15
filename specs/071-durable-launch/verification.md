# Verification

## Critical invariant mutations

- CI-001: Removing the completed-execution check in admission allowed an otherwise matching but still-running execution to write `launch.progress-changed`. The focused admission test failed before replay. The restored check rejects the incomplete run and the same test admits a completed run only once.
- CI-002: Treating a service-wide breach as a group breach made the service-only launch enter protection instead of holding. The focused watcher test failed. The restored check protects only the experiment with a valid group breach; the disposable healthy case also proves that an invalid interval does not advance the evidence boundary.
- CI-003: Removing the current request ID comparison let an authorized person's stale decision turn off a held launch's flag. The focused watcher test detected the change. With the comparison restored, the Orchestrator records the rejection and issues no effect.

The mutations were run separately. The affected synthetic tests are in `apps/orchestrator/test/app/managed-launch.test.ts`.

## Disposable demonstration

The [quickstart](quickstart.md) exercises Studio approval and decision APIs, a scripted Runner, local repositories and a local code host with disposable PostgreSQL. `orchestrator serve` consumes the admission and runs the timed checks. The controlled cases cover continued protection pending comparison, protection after a lost response and restart, and a valid decision after insufficient evidence.

## Convergence and automated checks

- Convergence checked the 17 story scenarios, FR-001–FR-011, CI-001–CI-003 and the plan's storage, compatibility and validation decisions. T013–T016 remain beyond the accepted scope.
- Before code review, `bun run check` passed 3,009 synthetic tests across 222 files and all checks in 18.0 seconds. `bun run check:fast` passed in 12.0 seconds on the earlier commit; both exported schema checks reported 61 current contracts.
- The nine-file focused integration run passed 172 tests in 45.9 seconds. Its CLI fixture intentionally starts current components on a baseline-only synthetic database to verify the coordinated upgrade; the relaunch applies the launch migrations. The later catch-up assertion and expanded store contract passed 27 integration tests in 46.8 seconds.
- After the first code review, the rerun passed 51 integrations in 61.0 seconds across the Orchestrator end-to-end and store contract files and the Studio Web rendering file. It includes persisted queue order and shared-flag ownership across restart.
- The second code review gate passed 3,011 synthetic tests across 222 files, with `bun run check` in 19.4 seconds and `bun run check:fast` in 15.0 seconds.
- The pre-PR draft check passed 3,012 synthetic tests across 222 files in 22.5 seconds.
- For T021, the fast regression first failed when protection selected flag-off ahead of unresolved configuration and targeting. The corrected controller keeps the claim while it observes the original effect. The disposable integration restarts during this hold and confirms that competing launches wait until targeting, flag-off and experiment end are confirmed in order. Both reviewers passed the [approved correction](review.md#approved-t021-correction-review). `bun run check` and `bun run check:fast` passed 3,015 synthetic tests across 222 files in 18.2 and 13.6 seconds respectively. The final focused Orchestrator integration run passed 28 tests across two files in 56.7 seconds.
- Rebased on `f97c1bf` (#107): the two launch migrations are in the binary release manifest as well as the database preparation list, and `serve` retains the upstream workspace validation. At `eaf7e70`, both checks passed 3,114 tests across 245 files (18.3 and 15.2 seconds). The five-file focused run passed 42 integrations in 57.3 seconds, covering launch recovery, store, migrations, application startup and compiled release candidate validation. The five site pages were recaptured and reviewed on this base.
- The full integration suite runs once on the rebased head in the merge queue.

## Visual review

A disposable browser rendered the built site and the Studio Web standalone page. The standalone relay supplied synthetic API responses; the browser opened the active request from Home and submitted a decision against that exact request before rendering the confirmed effects. The PNGs in `.openchamber/screenshots/` use the `071-` prefix: Concepts, Workspace, Orchestrator, Studio, Build status, Home pending, artifact, execution, launch held and launch protected.
