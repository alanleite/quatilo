# Tasks: Studio artifact lists

**Input**: [spec](./spec.md), [plan](./plan.md), [data model](./data-model.md), [contract](./contracts/api.md)

## Phase 1: Setup

- [x] T001 Verify migrations and existing API behavior in `apps/studio/` and `scripts/db-prepare.ts`.

## Phase 2: Foundational

- [x] T002 Add Studio-owned ordered migration for update time, backfill, collection revision, grants and indexes using the repository migration registry.
- [x] T003 Add update-time and revision transaction contracts for every mutation including archive, inputs, reactions, comments, round results and retries in `apps/studio/src/testing/studio-store.contract.ts`; verify commit and rollback and fake/PostgreSQL parity using `apps/studio/test/studio-store.contract.test.ts` and `apps/studio/test/integration/studio-store.contract.test.ts`.
- [x] T004 Implement the new state and transactional updates in `apps/studio/src/ports.ts`, `apps/studio/src/testing/studio-store.fake.ts` and `apps/studio/src/adapters/postgres-studio-store.ts`.

## Phase 3: User Story 1 — Browse work

**Independent test**: Traverse multiple pages including tied creation times and archives without reading history.

- [x] T005 [US1] Write failing validation and pagination tests in `apps/studio/test/domain/list-cursor.test.ts` and `apps/studio/test/app/artifact-list.test.ts`.
- [x] T006 [US1] Define query, summary and cursor validation in `apps/studio/src/domain/`.
- [x] T007 [US1] Add paginated summary query to `apps/studio/src/ports.ts`, fake and contract suite in `apps/studio/src/testing/`.
- [x] T008 [US1] Implement bounded query in `apps/studio/src/adapters/postgres-studio-store.ts` and run both port contract tests.
- [x] T009 [US1] Add versioned list request and preserve legacy request in `apps/studio/src/app/handle-request.ts`, `apps/studio/src/app/operations.ts` and `apps/studio/src/main.ts`; test them in `apps/studio/test/app/`.

## Phase 4: User Story 2 — Find relevant work

**Independent test**: Exercise each filter and combinations before page limit, for different people.

- [x] T010 [US2] Write failing action eligibility tests covering roles, reactions, required inputs and a retry after the requester reacted in `apps/studio/test/domain/` and `apps/studio/test/app/`.
- [x] T011 [US2] Implement shared domain decisions and current-data query filtering in `apps/studio/src/domain/`, `apps/studio/src/adapters/postgres-studio-store.ts` and `apps/studio/src/testing/studio-store.fake.ts`.
- [x] T012 [US2] Verify filter combinations, mid-batch full pages, exact end at cap, empty short pages, timestamp precision, stored title, no full history reader, no private inputs or content hashes in `apps/studio/src/testing/studio-store.contract.ts` and `apps/studio/test/app/`.

## Phase 5: User Story 3 — Follow a list

**Independent test**: Exercise one collection connection, races, reconnect and token revocation.

- [x] T013 [US3] Write failing stream, coalescing, race, token and no-content-hash tests in `apps/studio/test/integration/artifact-list-stream.test.ts`.
- [x] T014 [US3] Add collection revision read to `apps/studio/src/ports.ts`, fake and PostgreSQL adapter with the shared contract suite.
- [x] T015 [US3] Implement authenticated stream, ready, coalescing, revocation and cancellation in `apps/studio/src/main.ts` and `apps/studio/src/app/`.
- [x] T016 [US3] Test stream-first, refresh and reconnect procedure against `/v1/artifacts/updates` in `apps/studio/test/integration/`.

## Phase 6: Polish and evidence

- [x] T017 Update `specs/007-studio/contracts/api.md`, `specs/053-studio-list-queries/contracts/api.md`, `docs/status/build.md` and any outdated `docs/architecture/studio.md` statements.
- [x] T018 Prove CI-001 and CI-002 by breaking and restoring their guarded behavior and record evidence in `specs/053-studio-list-queries/`.
- [x] T019 Run `bun run check`, `bun run check:fast` and the queued `bun run test:integration`; record results in `specs/053-studio-list-queries/`.
- [x] T020 Review screenshots of every changed site page in the browser pool and verify `specs/053-studio-list-queries/quickstart.md`.
- [x] T022 Test concurrent writers, lock order, contention and upgrade of preexisting records in `apps/studio/test/integration/` and `scripts/integration/db-prepare.test.ts`.

## Dependencies and execution

T001–T004 precede the stories. US1 precedes US2 and US3 because both extend its list contract. Tests precede their implementations; within a story independent tests can run in parallel. US1 is the first independently verifiable delivery. No UI migration is included.

## Follow-ups from review

- [ ] T021 [follow-up] needs decision: signal changes to workspace role files so a live list refreshes when eligibility changes; excluded by lead decision, current reads use current roles.
- [ ] T023 [follow-up] needs decision: restrict or share collection stream polling to bound load from many streams; artifact review Sonnet round 2; needs an additional mechanism beyond the present plan.
- [ ] T024 [follow-up] needs decision: examine lock ordering for future transactions that change multiple artifacts; code review Sonnet round 1; a broader write-coordination mechanism is outside this feature.
