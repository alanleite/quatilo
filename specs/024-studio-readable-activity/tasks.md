# Tasks: Readable artifact activity

## User Story 1 — Execution progress

Independent test: a history with multiple runs, attempts, failures and PR events renders distinct current progress without inventing facts.

- [x] T001 [US1] Write failing projection tests in `apps/studio-web/test/domain/artifact-events.test.ts`: distinct and unnamed runs, name collisions, out-of-order attempts and late ends, malformed optional fields, unknown events and incremental events with position deduplication.
- [x] T002 [US1] Project execution names, steps, attempts, failure categories and PR events in `apps/studio-web/src/domain/artifact-events.ts`.
- [x] T003 [US1] Write failing component tests in `apps/studio-web/test/integration/page.test.tsx`, including incremental updates, and render progress in `apps/studio-web/src/adapters/page/screens/ArtifactEvents.tsx`. Test HTTP(S), javascript, data, relative, invalid and non-string PR links.

## User Story 2 — Artifact history

Independent test: a history of flow and step events shows grouped actions, people, and readable times.

- [x] T004 [US2] Write failing grouping and time tests in `apps/studio-web/test/domain/artifact-events.test.ts`, including interleaved contexts, flow-only, flow-and-step and context-free events, names and unknown names, invalid and future dates and malformed fields.
- [x] T005 [US2] Implement grouping and time formatting in `apps/studio-web/src/domain/artifact-events.ts`.
- [x] T006 [US2] Write failing rendering tests in `apps/studio-web/test/integration/page.test.tsx`, including empty, loading and disconnected states, and render the grouped history in `apps/studio-web/src/adapters/page/screens/ArtifactEvents.tsx`.

## Verification and delivery

- [x] T007 Review synthetic before/after desktop and mobile captures from the disposable browser pool and record paths in `specs/024-studio-readable-activity/quickstart.md`.
- [x] T008 Update any outdated documentation including `docs/status/build.md` if needed.
- [x] T009 Run convergence, full `bun run check`, then the configured code review; record results and follow-ups in `specs/024-studio-readable-activity/`. Done in PR #54.
- [x] T010 Open the PR with evidence and missing-data observations; the lead runs the full check again right before merge. Done in PR #54.

## Dependencies

T001 precedes T002 and T003; T004 precedes T005 and T006. The two stories can be tested independently, but both touch the same domain and view files, so implement sequentially. Verification follows both.

## Follow-ups from review

- [ ] T011 [follow-up] needs decision: assess and optimize repeated projection for very large histories at `apps/studio-web/src/domain/artifact-events.ts`, raised by `claude-agent/sonnet` (code review, round 1); the product scope does not define a history size or performance target, and broader optimization is outside this presentation change.
