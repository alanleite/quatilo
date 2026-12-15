# Verification

Run `bun run check` and `bun run test:integration` with synthetic fixtures.
Run the fact-store and component Facts contract suites on their fake and
PostgreSQL adapters. Exercise invalid payload and unknown version paths and
verify rollback and position. Run the architecture check's injected violation
test. Compare full valid projections to the pre-change expectations.

## Evidence

- After syncing with PR #81, `bun run check`: 2,645 synthetic tests passed in
  173 files; full check 27.1 seconds. Three pre-existing lint warnings remain.
- After that sync, `bun run test:integration`: 577 tests passed in 92 files;
  188.0 seconds. The new HTTP contract test was also rerun after its fact-log
  access moved behind the package: three tests passed.
  Its PostgreSQL containers and scripted local model responses are synthetic;
  no provider was contacted.
- The existing Studio and Orchestrator Facts contracts check their previous
  valid projections against both fake and PostgreSQL adapters.
- With history validation disabled, both invalid-payload and unknown-version
  PostgreSQL contract tests failed; restoring it made them pass. The
  architecture test failed before the boundary rule was implemented and
  passes with the rule. The code-review watcher regression test failed on
  two extra code-host calls before its fix and passes after it.
- The changed Status and Communication pages were reviewed from the built HTML
  with embedded CSS in the browser pool; captures
  `.openchamber/screenshots/build-orchestrator.png` and
  `.openchamber/screenshots/communication.png`.
- The static table check catches named SQL references in workspace code and SQL
  files, including quoted and qualified names; dynamically assembled names
  cannot be proven absent by that check.
