# Tasks: Artifact execution events

**Input**: `specs/022-studio-artifact-events/` design documents.
**Tests**: Fast domain tests, fake and real adapter contracts, process stream tests, UI tests and the full check.

## Phase 1: Setup

- [x] T001 Record maintainer approval and delegated schema in `specs/022-studio-artifact-events/spec.md`.

## Phase 2: Foundational

- [x] T002 Define and test the allowlist and reduced fields in `apps/studio/src/domain/artifact-events.ts` and `apps/studio/test/domain/artifact-events.test.ts`.
- [x] T003 Add projected-event port in `apps/studio/src/ports.ts`, fake and contract in `apps/studio/src/testing/`, and fake contract test in `apps/studio/test/`.
- [x] T004 Add Studio projection table in `apps/studio/sql/schema.sql` and PostgreSQL adapter and contract test in `apps/studio/src/adapters/` and `apps/studio/test/integration/`.
- [x] T005 Add projection use case and independent backfilling named reader in `apps/studio/src/app/` and `apps/studio/src/main.ts`, committing writes with the cursor; test restart and backfill.

## Phase 3: User Story 2 — API access (P1)

**Goal**: A client reads and follows a single artifact's permitted events.
**Independent test**: Request history and resume the stream with unauthorized, cross-artifact and forbidden-type facts present.

- [x] T006 [US2] Test and implement authenticated GET, artifact existence and cursor validation in `apps/studio/src/domain/api.ts` and `apps/studio/src/app/handle-request.ts`.
- [x] T007 [US2] Test and implement resumable stream in `apps/studio/src/main.ts`, with the real HTTP adapter contract in `apps/studio-web/test/integration/`, proving events between GET and connect and after reconnect are received.
- [x] T008 [US2] Verify event positions are positive decimal strings, zero is only the empty cursor, and stream selection is strictly greater than the requested position in `apps/studio/src/domain/` and `apps/studio/test/`.

## Phase 4: User Story 1 — Artifact progress (P1)

**Goal**: A person sees current execution and artifact history.
**Independent test**: Render a representative history, deliver a new stream event and verify the panel changes without duplicates.

- [x] T009 [P] [US1] Test and implement the event reducer in `apps/studio-web/src/domain/` and `apps/studio-web/test/`.
- [x] T010 [US1] Extend `apps/studio-web/src/ports.ts`, HTTP adapter, fake and shared contract for history and streaming.
- [x] T011 [US1] Follow GET and SSE with cleanup, reconnection and deduplication in `apps/studio-web/src/adapters/page/follow-events.ts` and tests in `apps/studio-web/test/`.
- [x] T012 [US1] Render execution, observed steps, failures, PRs and timeline on the artifact page using existing components in `apps/studio-web/src/adapters/page/`, with rendering tests in `apps/studio-web/test/integration/`.

## Phase 5: Verification and delivery

- [x] T013 Update `docs/architecture/studio.md`, `docs/status/build.md`, `specs/007-studio/contracts/api.md` and any other outdated docs.
- [x] T014 Prove CI-001 by breaking each authentication, allowlist and artifact-isolation guard, running its test and restoring it; record evidence in `specs/022-studio-artifact-events/`.
- [x] T015 Prove CI-002 by breaking hash exclusion, running its test and restoring it; record evidence in `specs/022-studio-artifact-events/`.
- [x] T016 Review screenshots of each changed site page and artifact screen in the disposable browser pool; record evidence in `specs/022-studio-artifact-events/`.
- [x] T017 Run `/speckit.converge` and `bun run check` with disposable databases and Runner credentials; record results in `specs/022-studio-artifact-events/`.
- [x] T018 Run the two-model code review after convergence and passing checks; fix in-scope defects and record other findings in `specs/022-studio-artifact-events/tasks.md`.
- [x] T019 Open a PR without merging, including evidence, reviews and follow-ups. The lead runs the full check immediately before merge and pastes its summary in the PR while CI is disabled. Done in PR #53.

## Dependencies and execution

T002–T005 provide the projection shared by both stories. T006–T008 deliver the API independently; T009 can run independently, while T010–T012 consume that API. Tests precede implementations. Finish both stories before verification. Parallel opportunities include T002 and T009; no extra worker is required. The MVP is the read API followed by the reference panel.
