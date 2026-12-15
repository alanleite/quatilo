# Tasks: Artifact file library

**Input**: `specs/056-artifact-library/spec.md`, `plan.md`, `research.md`, `data-model.md`, `contracts/` and `quickstart.md`.

## Phase 1: Setup

- [x] T001 Confirm the current schema and migration ordering in `scripts/db-prepare.ts` and `packages/content-store/sql/`.

## Phase 2: Foundation

- [x] T002 Write preserved-data, failed-upgrade and concurrent migration tests, including an open pre-upgrade reaction followed by an attachment, in `scripts/integration/db-prepare.test.ts`.
- [x] T003 Add owned ordered migrations and grants for library metadata and Studio content writes, register them in `scripts/db-prepare.ts`, and preserve baseline checksums.
- [x] T004 Extend `apps/studio/src/domain/run.ts` and `apps/studio/src/testing/fake-database.ts` for `data-model.md LibraryFile.hash`, `Selection.revision`, `LibraryAction.operation`, `LibraryAction.context`, `Reaction.selection` and `FinishedStep.selection`.
- [x] T005 Extend `packages/content-store/src/ports.ts`, its PostgreSQL adapter and fake for transaction-aware writes; run the common contract in `packages/content-store/test/` and `test/integration/`.
- [x] T006 Extend StudioStore and ContentStore ports, fake and shared contracts in `apps/studio/src/ports.ts` and `apps/studio/src/testing/`, and run both fake and PostgreSQL contracts.
- [x] T007 Extend Studio fact contracts and generated schemas via `packages/contracts/src/domain/types/studio-facts.ts` and `bun run contracts:export`; test historic facts and conversion in `packages/contracts/test/`.

## Phase 3: User Story 1 — Share a reference

**Independent test**: One person attaches supported binary content, another lists and downloads exact bytes; invalid, unauthorized and interrupted requests leave no partial file.

- [x] T008 [US1] Add tests for types, sizes, quota, duplicate bytes, first name, retry, safe download headers and cross-artifact guessed IDs in `apps/studio/test/domain/` and `apps/studio/test/app/`, including oversized, no-length, chunked, interrupted and retried uploads; verify archived artifacts list/download but refuse writes.
- [x] T009 [US1] Implement `data-model.md LibraryFile.name`, `LibraryFile.type`, `LibraryFile.size` and `LibraryFile.state` validation, attachment and download decisions in `apps/studio/src/domain/` and use cases in `apps/studio/src/app/operations.ts`.
- [x] T010 [US1] Add binary request parsing bounded while reading, authenticated artifact-scoped routes and safe download responses in `apps/studio/src/domain/api.ts`, `apps/studio/src/app/handle-request.ts` and `apps/studio/src/main.ts`; update `specs/007-studio/contracts/api.md`.
- [x] T011 [US1] Persist file metadata, operation IDs and bytes atomically through `apps/studio/src/adapters/postgres-studio-store.ts` and `apps/studio/src/adapters/postgres-content.ts`; test failure and races in `apps/studio/test/integration/`.
- [x] T012 [US1] Extend binary StudioApi port, HTTP adapter, proxy, fake and contract in `apps/studio-web/src/` and `apps/studio-web/test/integration/`; enforce bounds while reading and test oversized, no-length, chunked and interrupted uploads.
- [x] T013 [US1] Add library upload and authenticated download to both artifact screens in `apps/studio-web/src/adapters/page/screens/Artifact.tsx`; test empty, archived and failure states and both upload and deferred-round warnings.

## Phase 4: User Story 2 — Choose material and see history

**Independent test**: Two people consider, disregard and reattach a file; verify state, history, count and total-byte limits.

- [x] T014 [US2] Add state, quota, no-op, reattachment history, refused-outcome replay, operation-ID conflict and concurrent operation tests in `apps/studio/test/` and `apps/studio/test/integration/`.
- [x] T015 [US2] Implement selection changes, `data-model.md Selection.files`, monotonic revisions, history, facts and refresh notifications in `apps/studio/src/domain/`, `apps/studio/src/app/` and `apps/studio/src/adapters/`; test actual changes and no-ops.
- [x] T016 [US2] Add library state and history controls to both artifact screens in `apps/studio-web/src/adapters/page/screens/Artifact.tsx`, with synthetic and rendered-view tests in `apps/studio-web/test/`.

## Phase 5: User Story 3 — Approve exact material

**Independent test**: Change the selection between reactions, require new approvals and verify execution receives precisely the finished selection even after later changes.

- [x] T017 [US3] Add stale revision, A→B→A, duplicate reaction, preserved roles and inputs, legacy open reactions, immutable finished selection and concurrent selection-versus-reaction/completion tests in `apps/studio/test/` and `apps/studio/test/integration/`.
- [x] T018 [US3] Bind reactions, progress, finished state and facts to version, person, roles, input snapshot, selection revision and hashes in `apps/studio/src/domain/`, `apps/studio/src/adapters/postgres-studio-store.ts` and `packages/contracts/`.
- [x] T019 [US3] Update `listCandidates` in `apps/studio/src/adapters/postgres-studio-store.ts` and its fake/tests so invalidated reactions no longer satisfy needs-me.
- [x] T020 [US3] Show the selection actually approved, stale feedback and deferred-round notice in `apps/studio-web/src/adapters/page/screens/Step.tsx` and `apps/studio-web/src/adapters/page/reaction.ts`; test no public hash leakage.
- [x] T021 [US3] Add mismatched reaction and finish hashes, stale revisions, missing and extra hashes, missing/legacy selection, later selection, traversal and case-insensitive path-collision tests in `apps/orchestrator/test/domain/approval.test.ts` and `apps/orchestrator/test/app/execution.test.ts`.
- [x] T022 [US3] Verify approved selection and pass safe Runner references in `apps/orchestrator/src/domain/approval.ts` and `apps/orchestrator/src/domain/request.ts`; update `specs/016-orchestrator/contracts/` and integration tests.

## Phase 6: Verification and documentation

- [x] T023 Update `docs/status/build.md` including the deferred AI-round behavior, relevant API contracts, `apps/studio/AGENTS.md`, `packages/content-store/AGENTS.md` and any other documentation the feature leaves outdated.
- [x] T024 Prove CI-001 by breaking the Studio selection guard and Orchestrator approval guard in turn, running the relevant `apps/studio/test/` and `apps/orchestrator/test/` tests, and restoring each.
- [x] T025 Prove CI-002 by breaking preservation in the disposable upgrade test in `scripts/integration/db-prepare.test.ts`, then restoring it.
- [x] T026 Prove CI-003 by breaking artifact-scoped authorization in `apps/studio/test/app/`, then restoring it.
- [x] T027 Run `bun run check:fast`, `bun run check` and serialized `bun run test:integration`; record timings and failures in `specs/056-artifact-library/quickstart.md`.
- [x] T028 Capture and review both artifact views, step review and every changed site page in the disposable browser and record paths in `specs/056-artifact-library/quickstart.md`.
- [x] T029 Run `/speckit.converge` and the two-model code review, then open the PR with `specs/056-artifact-library/` and deferred AI-round behavior clearly described. Done in PR #99.
- [ ] T030 While CI is disabled, immediately before any future merge rerun `bun run check` and paste its summary into the PR.

## Dependencies & Execution Order

Foundation precedes all stories. US1 enables US2; US3 relies on the selection established by both. Each story has its own focused tests, but the first PR delivers all three together to preserve approvals. Web and Orchestrator tests can be prepared independently after the shared contracts are agreed; shared files and migrations must not be edited concurrently. The smallest independently demonstrable milestone is US1; it is not the complete requested first PR.

## Follow-ups from review

- [ ] T031 [follow-up] needs decision: bounded or paginated library history at `contracts/library.md`, raised by `claude-agent/sonnet` (artifact review, round 1); it adds a new public pagination mechanism.
- [ ] T032 [follow-up] needs decision: malware scanning for attachments at `contracts/library.md`, raised by `claude-agent/sonnet` (artifact review, round 1); it adds a new service or dependency.
- [ ] T033 [follow-up] needs decision: attachment rate limits and encryption at rest at `contracts/library.md`, raised by `claude-agent/sonnet` (artifact review, round 1); these add controls beyond the requested scope.
- [ ] T034 [follow-up] needs decision: operation ledger retention and operation-ID bounds at `data-model.md`, raised by `claude-agent/sonnet` (artifact review, round 2); these add new limits and retention policy.
- [ ] T035 [follow-up] needs decision: JSON parsing nesting and cost limits at `data-model.md`, raised by `claude-agent/sonnet` (artifact review, round 2); this adds a new resource-control policy.
- [ ] T042 [follow-up] needs decision: chronological library file ordering at `apps/studio/src/adapters/postgres-studio-store.ts`, raised by `claude-agent/sonnet` (code review, round 1); this needs an ordering decision and persistence change.
- [x] T043 Authenticate and check artifact access before buffering upload bodies in Studio and the web proxy; test refusals without reading the body.
- [ ] T044 [follow-up] needs decision: reserve library paths against collisions with version files at `apps/orchestrator/src/domain/approval.ts`, raised by `claude-agent/sonnet` (code review, round 1); this needs a new path policy.

## Phase 7: Convergence

- [x] T036 Preserve the operation identity across a web retry after an interrupted or lost response and test that no second history entry is written, per US1 edge cases and FR-008 (partial).
- [x] T037 Exercise concurrent quota and selection-versus-reaction changes against PostgreSQL, including A→B→A and legacy open reactions, per FR-007 and SC-002/SC-003 (partial).
- [x] T038 Prove a completed execution receives the approved binary contents after a later library change, and refuse missing, extra, mismatched and unsafe references, per FR-011 and SC-002 (partial).
- [x] T039 Cover file-type and size boundaries, archive, failures and interrupted or chunked binary transport through Studio and the web proxy, per FR-004 and SC-001 (partial).
- [x] T040 Complete transaction-aware content-store port, fake and shared contract coverage, and the failed and concurrent migration scenarios, per plan: ports and SC-003 (partial).

## Phase 8: Convergence

- [x] T041 Demonstrate in one integrated execution that a real Runner session reads the exact approved binary after the current library selection changes, per US3/AC6 and SC-002 (partial).
