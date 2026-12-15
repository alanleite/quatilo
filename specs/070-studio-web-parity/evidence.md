# Evidence: Studio web app parity with the Studio API

## Checks

On the branch rebased on `main` at `e294a03`, with spec 061 merged in:

- `bun run check`: 2866 synthetic tests pass, 20.5 s of the 480 s budget; `bun run check:fast`: 31.1 s of 60 s.
- Focused integration, `bun run test:integration` with the 16 files of `apps/studio-web/test/integration/`: 163 tests pass in 21.2 s. They include the contract suite on the HTTP adapter against Studio as a process on a disposable database (the versioned list's filters, `executionStopped`, paging without repeats, refused queries and cursors, needs me for two people, the latest flow run and a running step, changed since, the collection stream's `ready` and `changed`, a missing version file), and the screen and sequence tests, which live in that folder and run only in the integration suite.
- The full integration suite runs once in the merge queue on the rebased head. Before the rebase, one full run on this branch passed 796 tests with no failure; earlier runs that overlapped other suites failed only on five-second timeouts in other components.

## Critical invariants

- CI-001: with Home's needs-me read replaced by the plain active list in `src/adapters/page/list.ts`, `test/integration/list.test.ts` fails ("Home's waiting work is exactly what Studio lists as needing the person"); restored, it passes.
- CI-002: with the read on `changed` removed from `src/adapters/page/follow.ts`, two tests of `test/integration/follow.test.ts` fail, the collection one among them; with `onListSignal` always reading, `test/domain/artifact-list.test.ts` fails on the notice; restored, both pass.

## Screens in a disposable browser

A disposable run, not kept in the repository: Studio on its own PostgreSQL container from `scripts/test-database.ts`, the web app's contract workspace seeded through the API, a test stand-in of the Runner on the real queue writing one version with `fields.json`, `notes/summary.md` and `mockups/refund.html` and failing another round three times, and the web app served on the LAN. A disposable browser opened it directly; the images are kept outside the repository.

- Home at 1440 and 390 pixels: "Waiting for you 59" lists the needs-me work, the failed round as "Ask round failed · Ask AI again", the version with questions, and leaves out the pair ana already approved.
- The artifacts list at 1440 and 390 pixels, with and without filters, Archived and All in light and dark themes, and Unarchive on archived rows.
- The artifact page's library history: "ana attached refund-policy.md · Form › Ask, version 2 · 2026-12-15 01:55 UTC".
- The step page with the version's files as downloads.

Walked in the same browser: Load more grew the list from 50 to 60 rows and then disappeared; choosing the flow wrote `#/artifacts?flow=form` and listed the two active forms; choosing `notes/summary.md` fetched `/api/flow-runs/…/versions/2/files/notes/summary.md` with 200 and no alert; with the list filtered on `form`, a new artifact started through the API appeared by itself, with the indicator at Live.

Not walked: the Home's "More work waits" note with more than five pages, which the tests cover; the dark theme on Home. The screens were captured before the rebase on spec 061; the stopped executions on Home and the list's Stopped executions filter are covered by rendering tests, not by a capture.
