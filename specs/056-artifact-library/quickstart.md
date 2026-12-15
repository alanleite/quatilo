# Validation: Artifact file library

1. Run `bun run check:fast` during development and `bun run check` before delivery. Both use synthetic tests; no model provider is contacted.
2. Run the integration suite through the machine-wide queue using `bun run test:integration`; it uses disposable PostgreSQL and scripted sessions, never the shared development database.
3. Verify an existing installation's artifacts, approvals and content survive a coordinated upgrade, and that a failed upgrade preserves the previous state.
4. Exercise two signed-in people: attach and download binary content, disregard and reattach with another name, inspect the history, and test stale reactions and the 20-file and byte limits. Prove actual binary transport through the HTTP adapter and proxy against real Studio; standalone relay captures prove rendering only.
5. Approve a selection, change the current library afterwards, and verify the execution session receives only the hashes approved with the finished step. Tampered approval or finish facts refuse dispatch.
6. Capture and visually review both artifact views and the step review screen in the disposable browser. Check the upload warning and the explicit round-reading limitation. Static or mocked views do not prove binary upload.
7. Break and restore each CI guard from the plan and confirm its focused test fails without the guard and passes when restored.

## Evidence so far

- `bun run check` passed in 16.7 seconds with 2,764 synthetic tests.
- The serialized `bun run test:integration` passed 771 tests in 214.7 seconds; an earlier run exposed an outdated schema-count expectation, which was corrected.
- The Studio Web API contract against Studio and disposable PostgreSQL passed 24 tests, including a repeated attachment; the shared fake passed the same library scenario.
- Removing the stale-selection guard made `apps/studio/test/app/steps.test.ts` fail; restoring it passed. Removing the Orchestrator hash-match guard made `apps/orchestrator/test/domain/approval.test.ts` fail; restoring it passed.
- Changing the upgrade migration to overwrite existing artifact titles made both `apps/cli/test/integration/app-up.test.ts` and `scripts/integration/db-prepare.test.ts` fail their preserved-data comparisons; restoring the migration passed. Changing its selection default to one also failed the default-zero assertion.
- Replacing the authenticated caller with a fixed person made `apps/studio/test/app/library.test.ts` fail its unauthenticated check; replacing artifact-scoped lookup with a search across artifacts made the guessed-ID download return 200 rather than 404. Both tests passed after restoring their guards.
- disposable-browser captures, using standalone fixture responses, were reviewed at `.openchamber/screenshots/status-build.png`, `library-generic.png`, `library-cycle.png` and `library-step.png`. They prove appearance, not binary transport.
- A disposable browser interaction simulated a lost upload response, selected **Retry last request**, and asserted that both requests used the same operation ID; the Studio Web contract separately proves replay writes one history entry.
- The Studio Web HTTP contract crossed the proxy with PNG bytes; a separate Studio–Orchestrator integration attached a PNG, approved it, disregarded it, then checked the work item's approved reference and the stored bytes. The Orchestrator test uses a scripted Runner player rather than a real Runner mount.
- `apps/runner/test/integration/run-step.e2e.test.ts` passed 25 tests and verified a binary file at the library path byte for byte in the real Runner's prepared directory. Its focused real-container test also compared the file's hash from inside the session. These are separate Runner tests, not an end-to-end assertion inside the Orchestrator test.
- The Studio–Orchestrator integration now also runs a real Runner from the queue: after approval it disregards the approved PNG and considers a different PNG, then checks the hash computed inside the Runner container against both. The first execution session succeeds; the following session is stopped by the scripted player to clean up the test.
- Studio and the web proxy check authentication and artifact access before reading upload bodies. A proxy stream test counts zero reads for refused requests; a real Studio TCP test receives 401 and 404 before sending any body.
- Sol and Sonnet completed code review; findings and decisions are recorded in `analysis.md`.
