# Verification evidence

## Invariant mutation checks

The original guards were restored after each deliberate mutation; `git status` showed no remaining mutation.

- CI-001 authentication: replacing the authentication result with `ana` made `apps/studio/test/app/artifact-events.test.ts` fail: expected 401, received 200.
- CI-001 isolation: removing the fake adapter's artifact filter made `apps/studio/test/artifact-events.contract.test.ts` fail because artifact `b` appeared in artifact `a`'s history. The same contract runs against PostgreSQL.
- CI-001 allowlist: adding `run.validated` to the permitted projection made `apps/studio/test/domain/artifact-events.test.ts` fail because the prohibited event was returned.
- CI-002 content hash: adding `files` to the `step.finished` projection made that domain test fail with the private file and `sha256:secret` in the returned event.
- CI-001 stream revocation: removing the token recheck made `apps/studio/test/integration/artifact-events-backfill.test.ts` fail because an open stream returned an event instead of closing after the account password changed.

## Visual review

The disposable browser pool captured and exported before release. Reviewed screenshots are kept in `.openchamber/screenshots/` and outside the repository.

- `studio-final.png`: the changed Studio Architecture section after the token-revocation fix, built site, inline styles.
- `studio-ports.png`: the updated Studio port inventory after round 2.
- `build.png`: the changed Build status section, built site, inline styles.
- `artifact-v2.png`: the artifact and activity panel rendered from synthetic fixture events after round 2, not a live app session. The pull-request link uses the existing `app-link` style.

The fixture proves the visual layout only, not a live browser-to-Studio flow. The real HTTP adapter's integration contract separately tests history and stream reconnection against Studio and PostgreSQL.

## Full check

On 2026-12-09 UTC, `bun run check`, with `RUNNER_TEST_AI_CREDENTIALS` set to the maintainer's test credentials folder, passed on commit `80e3403` plus the working-tree changes including the backfill and follow tests. It ran 2,834 tests in 232 files with no failures, and passed lint, format, typecheck, architecture, Markdown, contract, docs and skill checks in 215.1 seconds of the 480-second budget. The paid suites reported 58 counted requests and two uncounted runs (memory and killed). A later merge gate still runs on the final commit immediately before merge.

After the code-review fixes, the same command on commit `4847f83` failed: 2,835 passed and two paid Runner tests failed in 345.5 seconds. The orchestrated Go run expected `item: "completed"` and instead returned `item: "given-up"` after three attempts with `diagnostic: "session-error"` (`apps/runner/test/integration/serve.e2e.test.ts:415`). The termination-signal test expected two `wait.sh 600` processes and observed zero (`apps/runner/test/integration/run-step.e2e.test.ts:1110`). The log contains no HTTP status or provider error for these failures, so their exact provider cause is unverified. The lead separately reported OpenRouter HTTP 402 `provider.quota` and OpenCode Go HTTP 429 with a weekly reset about 4.9 days away. The check reported 50 counted paid requests and two uncounted runs; no paid test was repeated after this failure.

The lead then authorized one check with `RUNNER_TEST_GO_MODEL=openrouter/z-ai/glm-5.3-flash`; it passed before sync with 2,837 tests and 54 counted requests. After rebasing on `ddeadf19f920155aacd8ce488f2bfb2064b05152`, the same full check passed on `c6d124437e54b069f94c48a9c5f6018365a8457f`: 2,841 tests in 232 files, zero failures, 206.9 seconds, 54 counted paid requests and two uncounted runs. Round 2 made further display and documentation fixes, so that result predates those fixes.
