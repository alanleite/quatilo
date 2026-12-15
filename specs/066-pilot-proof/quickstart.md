# Pilot proof quickstart

With Bun, Docker, Git and the pinned session image available, run the focused command documented in `docs/contributing/how-we-work.md`. It uses disposable synthetic resources and must report failed tests and pending dependencies distinctly.

Run `bun run check:fast`, `bun run check` and the full integration suite separately. Review the changed status pages in the disposable browser pool. Refer to [historical evidence](production-evidence.md), also linked from the contributing guide; do not run a production workload.

## Stopped-execution resolution

The focused command runs both cases in `apps/orchestrator/test/integration/orchestrator.e2e.test.ts`. The local code host refuses the second merge after the first succeeds, or loses the first merge's reply and becomes unreadable. The real Orchestrator records the stop. Studio shows its reason on the artifact and in the filtered list, refuses a person without a restart role, and records an authorized person's resolution note. The Orchestrator acknowledges that request without retrying the merge. Studio removes the artifact from the filtered list, offers a rerun and allows it to be archived.

## Isolation guard

The harness builds a synthetic image, puts each session on an internal network, supplies dummy provider credentials and replaces the test command's database URL with URLs for its disposable databases. An injected unexpected provider request changes a zero status to exit 1 (`syntheticExit(0, "unexpected synthetic provider request")`); the focused self-test `bun test scripts/synthetic-session/outcome.test.ts` checks that behavior. A direct `suiteRun` check confirmed that a supplied `DATABASE_URL` is replaced by its disposable URL. This checks the guard's decisions; it is not a proof of isolation against arbitrary hostile test code.

## Observation on 2026-12-14

`bun run test:pilot` completed with 69 passed, one skipped and no failures in 165.0 seconds. The historical result does not identify the skipped test. It started and restarted `quatilo up` with its own data, verified a CLI-created account and an API-created artifact, and checked session revocation. A separate Studio and Orchestrator journey used a Runner player and local GitHub stand-in to check listener dispatch and reruns. Separate real Runner containers checked run-folder cleanup, temporary marker separation and workspace copying. This run predated the stopped-execution resolution journey. The journeys are composed tests, not one continuous run through every component.

An interruption during active sessions initially left the test-owned `quatilo up` volume and directories; those were cleaned by hand. After the proof's scoped cleanup was added, another SIGINT during the Studio journey exited 130 and its named container, volume and directories were absent. A second concurrent Pilot proof continued and completed: 67 passed, one skipped. Cleanup failures retain the registry and return failure. SIGKILL, machine failure or a failed Docker cleanup can still leave resources; inspect the run's reported resources before removing only those.

The full synthetic check passed with 2,803 tests in 201 files, and the full integration suite passed with 785 tests and one skipped in 112 files, under the machine's shared integration lock. Two pre-existing lint warnings and the documentation build's chunk-size warning remain.
