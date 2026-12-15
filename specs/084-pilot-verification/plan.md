# Implementation Plan: Close Pilot verification gaps

## Approach

- **Studio and workspace:** Keep the existing catalog and add an optional mockup to `change.spec`. Its two skills produce or preserve a single standalone HTML file for a UI change. Add a standalone form flow for direct approval. Update the Studio loader assertions and use the example form in an API test that saves the required input and approves without a session.
- **Orchestrator and workspace:** Declare the five existing disk simulators. Build their entries offline from the checkout and install them into the example copy. Seed a flag and metric inventory, keeping writable provider data outside the copy. Operators supply fresh readings for their approved rollout. Provision the example for candidate validation (`validate-workspace.test.ts`, `release-build.test.ts`); omit `plugins/` and generated `node_modules/` when copying it for the launch-independent CLI `app-up`, `installed-release`, `studio.e2e` and `invalid-history` fixtures. Exercise the real plugin host with present, missing and stale resource evidence. The existing merge gate applies the result.
- **Orchestrator simulation:** Run three focused scenarios of the existing orchestrator process integration harness, with a disposable Studio API, played Runner, local code host, fake clock and disk-backed provider fixture. Exercise approval of the paired files, checked merge, admission, due observation and the three outcomes. Print the ordered persisted launch facts. Keep the older adapter/replay test in the integration suite.
- **Studio Web:** Reuse the page adapter's test seams and HTTP contract tests for the loaded preview and the Resolved button. No new UI or server behavior is required.
- **Status and proof:** Correct the affected site and operator docs, run local checks and focused integration, and visually review each changed site page.

## Constitution Check

Workspace behavior stays in configuration (I). Studio records the simulated human approvals; the Orchestrator still checks the exact paired files before merge and uses the approved rollout for launch (II, III). The simulation asserts failure paths as well as success (IV, V). No new runtime dependency, port, migration, capability or production effect is added (VI, VII, IX). Captured facts and docs distinguish synthetic evidence from live integrations (VIII). The existing architecture for Studio and the Orchestrator applies; no new design approval is needed.
