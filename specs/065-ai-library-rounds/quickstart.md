# Validation quickstart

From the worktree with Bun installed, after implementation:

1. Run `bun run test` and `bun run check`; record results. Run `bun run test:integration` separately with Docker available; it provisions disposable PostgreSQL and must not use the shared development database.
2. In Studio fast and integration scenarios, attach a binary and another file, disregard one, start a round, change the selection, and retry after invalid output. Check exact bytes, read-only paths, frozen snapshot and filtered previous versions on both attempts. Verify `fields.json`, HTML and SVG remain available.
3. Complete a batch containing valid supported files, excluded output, repeated hashes and an existing disregarded hash. Check the version retains all output; new supported content enters once; existing name/state is unchanged. Exercise invalid JSON, corrupt/missing bytes, file size, considered and total quotas, concurrency and replay: no partial admission/version, and retry reports the reason.
4. Run the disposable migration scenario from pre-feature data containing versions, approvals, reactions and library history; verify preservation, null legacy snapshot, a known-empty snapshot and the no-start-skill case.
5. Inspect current and historical version API responses and Step, Version and Library screens: generation vs current/approved selection are distinguishable, generated origins are truthful, no public hash appears, and no deferred-round warning remains. Review screenshots of changed pages with the repository visual-review procedure.
6. Prove CI-001 and CI-002 by temporarily breaking each protected behavior, observing its targeted test fail, restoring it and recording the failure evidence. Before merge run `bun run check` locally again and paste its summary in the PR while CI is disabled.

## Evidence

- After the code-review fixes, `bun run check` passed 2,830 synthetic tests in 18.1 seconds, and `bun run check:fast` passed the same 2,830 tests in 14.4 seconds. Both exclude integration and real model providers.
- `bun scripts/test-database.ts bun test apps/studio/test/integration/library-rounds.test.ts` passed four tests, including both last-slot orderings and a concurrent race, against disposable PostgreSQL.
- An initial serialized full integration run passed 786 tests and failed two: the schema export count and the pre-upgrade CLI row comparison needed to account for the new schema. Both focused tests passed after correcting their expectations while preserving the upgrade comparison.
- After the code-review fixes, serialized `bun run test:integration` passed 789 tests across 113 files in 221.4 seconds, including the real-Runner library scenario and disposable upgrade.
- The Runner's existing focused integration test passed with 82 checks, including binary materialization, container hash and read-only mount. This alone is not a Studio-to-Runner test.
- The focused `round-library.e2e.test.ts` passed with a real Runner and scripted provider: the session verified the original binary after selection changed and Studio admitted its `proof.txt`. The first run failed before a session because its fixture configuration was invalid; the fixture was corrected and the test rerun.
- The disposable browser captures `.openchamber/screenshots/step.png`, `version.png`, `library.png`, `build.png` and `build-change.png` were visually reviewed. Studio's screens used standalone relay fixtures, not a live Studio; these captures do not prove upload or download.
- CI-001: replacing the round's stored `generationFiles` with the current selection made `round-request.test.ts` fail: the retry received `hidden.md` instead of the captured `image.png`. Restoring the stored snapshot passed.
- CI-002: removing hash deduplication made `library.test.ts` fail with duplicate admissions. Restoring the guard passed the focused tests.
