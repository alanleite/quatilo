# Tasks: Archive artifacts safely

**Input**: [spec.md](spec.md), [plan.md](plan.md), [data-model.md](data-model.md), [contracts](contracts/) and [quickstart.md](quickstart.md).

**Tests**: Write tests first and observe failure before implementation. Synthetic tests use fakes; database and process tests use disposable infrastructure and no real provider credentials.

## Phase 1: Foundational migration

- [x] T001 [US2] Add the first ordered Studio-owned migration and migration-file discovery in `scripts/db-prepare.ts`: remove the V0 constraint forbidding an archived current flow, preserve the paired archive fields and add the narrow locked-read function.
- [x] T002 [US2] Adapt V0-specific and fresh-database tests in `scripts/integration/db-prepare.test.ts`, including rollback and role grants.
- [x] T003 [US2] Test `quatilo up` on V0 data with canonical before/after hashes in `apps/cli/test/integration/app-up.test.ts`.

## Phase 2: User Story 1 — Archive and restore work

**Goal**: Archive a flow waiting for a person without admitting work or mutations after archive.

**Independent test**: Archive and restore an idle artifact; race archive with each admission and mutation on a disposable database.

- [x] T004 [US1] Add failing archive and refusal tests in `apps/studio/test/domain/archive.test.ts` and `apps/studio/test/app/artifact-archive.test.ts`; write the PostgreSQL races in T013 before implementing the guards.
- [x] T005 [US1] Define archive blockers and `artifact-busy` in `apps/studio/src/domain/archive.ts` and `apps/studio/src/domain/errors.ts`; update `apps/studio/src/domain/api.ts`.
- [x] T006 [US1] Extend `StudioStore` in `apps/studio/src/ports.ts` with an authoritative transactional blocker read; keep its existing artifact row `FOR UPDATE`.
- [x] T007 [US1] Extend `apps/studio/src/testing/studio-store.contract.ts` and `apps/studio/src/testing/studio-store.fake.ts` for lock and blocker behavior; run its contract in `apps/studio/test/studio-store.contract.test.ts` and `apps/studio/test/integration/studio-store.contract.test.ts`.
- [x] T008 [US1] Implement the Studio store changes and minimal role access in `apps/studio/src/adapters/postgres-studio-store.ts` and the migration registered by `scripts/db-prepare.ts`.
- [x] T009 [US1] Guard archive, rename, restart and flow-run operations in `apps/studio/src/app/operations.ts` and `apps/studio/src/app/context.ts`, and asynchronous results in `apps/studio/src/app/handle-fact.ts`; retain and report an unexpected archived result rather than advancing the reader.
- [x] T010 [US1] Extend `OrchestratorStore` in `apps/orchestrator/src/ports.ts`, its fake and shared contract in `apps/orchestrator/src/testing/`, and its real adapter in `apps/orchestrator/src/adapters/postgres-orchestrator-store.ts`, to read the archive column under `FOR SHARE` for the execution-start transaction.
- [x] T011 [US1] Serialize listener and restart admission in `apps/orchestrator/src/app/handle-fact.ts` and test its fake and PostgreSQL contracts under `apps/orchestrator/test/`.
- [x] T012 [US1] Test admitted Runner work and late results in `apps/runner/test/` and `apps/studio/test/`, retaining existing facts and without introducing coordination events.
- [x] T013 [US1] Add real PostgreSQL races for each source in `apps/studio/test/integration/concurrency.test.ts` and the relevant Orchestrator and Runner integration tests, following `contracts/concurrency.md`; cover the stopped execution, fresh snapshot after waiting, and separate activity reader.
- [x] T014 [US1] Update archive availability, failure text and control recovery in `apps/studio-web/src/domain/` and `apps/studio-web/src/adapters/page/screens/Archived.tsx`; extract a sequence over `StudioApi` and test success, refusal and rejected promise in `apps/studio-web/test/integration/`.
- [x] T015 [US1] Update the Studio API contract `specs/007-studio/contracts/api.md` for `archived=false` and the archive behavior, and the archive contract `specs/037-artifact-archive/contracts/api.md`.

## Phase 3: Evidence and delivery

- [x] T016 Prove CI-001 by breaking the guard and recording a failing race test, then restore it; record proof under `specs/041-archive-artifacts/`.
- [x] T017 Prove CI-002 by breaking preservation and recording a failing hash test, then restore it; record proof under `specs/041-archive-artifacts/`.
- [x] T018 Update the approved direct-read exception in `docs/architecture/decisions.md`, `docs/architecture/communication.md`, `docs/architecture/orchestrator.md` and `apps/orchestrator/AGENTS.md`; add the approved archive rule in `docs/architecture/studio.md`, update progress in `docs/status/build.md`, and correct other outdated documentation and contracts.
- [x] T019 Run `specs/041-archive-artifacts/quickstart.md`, review screenshots of all changed Studio web and site pages, and save evidence for the pull request.
- [x] T020 Run `/speckit.converge`, `bun run check`, `bun run test:integration` and the required code review; record the results under `specs/041-archive-artifacts/`.
- [x] T021 Open a pull request with the checks, race evidence, migration hashes and button test; do not merge.

## Dependencies and strategy

T001–T003 establish the migration and may be tested independently. T004–T015 form the archive safety slice: write the T013 races before implementing the guards; T006–T008 precede T009 and T010; T010 precedes T011. T012–T013 prove the asynchronous paths. T014 and T015 can be prepared independently of database adapter work. T016–T021 follow the implementation and must not be skipped.

The smallest deliverable is the full archive safety slice with the migration, not a UI-only or flow-start-only guard. Begin implementation only after `/speckit.analyze` and required approvals.

## Phase 4: Convergence

- [x] T022 Complete controlled PostgreSQL races for retry and restart requests in both orders, including their facts and work, per SC-001 and T013 (partial).
- [x] T023 Exercise real Orchestrator listener and restart admission against archive in both lock orders, rather than only calling the locked-read function directly, per FR-002 and T013 (partial).
- [x] T024 Exercise Runner claim, finish and result processing against archive, including both lock orders and the queue-to-fact-read transition, per FR-002 and T013 (partial).
- [x] T025 Prove restoration followed by each previously refused action, and preserve the full race evidence, per SC-001 and T013 (partial).

## Follow-ups from review

- [ ] T026 [follow-up] needs decision: measure and, if needed, index fact-log queries by cause at `packages/fact-log/src/adapters/postgres-store.ts`, raised by claude-agent/sonnet (code review, round 1); a new index needs a fact-log-owned migration and is outside this change.
