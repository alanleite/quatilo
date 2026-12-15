# Tasks: AI rounds and artifact files

**Inputs**: [spec.md](spec.md), [plan.md](plan.md), [research.md](research.md), [data-model.md](data-model.md), [contract](contracts/round-library.md).

Write tests first and confirm they fail for the missing behavior. Paths below are relative to repository root.

## Phase 1: Setup

- [x] T001 Inspect current schema migration registration, Studio store contract harness and screens in `apps/studio/sql/`, `apps/studio/src/testing/studio-store.contract.ts` and `apps/studio-web/src/adapters/page/screens/` before editing; preserve existing data and work.

## Phase 2: Foundation

- [x] T002 Extend shared store contract tests for round/version snapshot persistence, legacy null vs empty, and transactional rollback in `apps/studio/src/testing/studio-store.contract.ts`.
- [x] T003 Implement additive snapshot persistence for `data-model.md GenerationSelection.entries` and fake support in `apps/studio/sql/migrations/003-round-library.sql`, `apps/studio/src/domain/run.ts`, `apps/studio/src/ports.ts`, `apps/studio/src/adapters/postgres-studio-store.ts` and `apps/studio/src/testing/studio-store.fake.ts`; preserve existing rows and in-flight unknowns.
- [x] T004 Run the shared suite on fake and real adapters through `apps/studio/test/` and `apps/studio/test/integration/`; add a disposable pre-upgrade fixture with an in-flight round proving existing versions, reactions, approvals and library survive in `scripts/integration/db-prepare.test.ts`.

## Phase 3: US1 — Use considered references in a round (P1)

**Goal**: Freeze, deliver and display the precise references. **Independent test**: begin with a binary, change selection, retry and inspect both attempts and current/historical version views.

- [x] T005 [P] [US1] Add failing request tests for binary reference paths, ID/path collisions, filtered prior/finished versions and exclusions, including a formerly version-only file attached and disregarded between attempts, in `apps/studio/test/app/round-request.test.ts`.
- [x] T006 [P] [US1] Add failing round tests for retry after concurrent selection changes, legacy unknown with a clear reason and no live-selection substitution, empty selection and a step without a start skill in `apps/studio/test/app/rounds.test.ts`.
- [x] T007 [P] [US1] Add API and UI tests for current and historical generation selection, unknown versus empty, separation from current/approved selection, and absence of public hashes in `apps/studio/test/app/` and `apps/studio-web/test/`.
- [x] T008 [US1] Capture selection under lock at creation, persist it for rounds and first versions without a start skill, and propagate it to resulting versions in `apps/studio/src/domain/decisions.ts` and `apps/studio/src/domain/run.ts`; safely fail unknown legacy retries unless exact original selection can be reconstructed.
- [x] T009 [US1] Build ID-based collision-safe `payload.versions` entries and request paths from frozen snapshot; freeze filtered prior file manifests at round creation and reuse on retries, retaining `fields.json`, HTML and SVG in `apps/studio/src/domain/round.ts`.
- [x] T010 [US1] Extend version/current response projections without hashes in `apps/studio/src/domain/view.ts` and `apps/studio/src/app/handle-request.ts`, preserving distinct current and approved selections.
- [x] T011 [US1] Render current and historical generation references, including unknown/empty, on `apps/studio-web/src/adapters/page/screens/Step.tsx` and `apps/studio-web/src/adapters/page/screens/Version.tsx`, updating `apps/studio-web/src/domain/api.ts` and fake API as needed.
- [x] T012 [US1] Verify Runner materializes exact binary bytes from existing version inputs read-only using the existing `apps/runner/test/` coverage and exercise Studio/Runner integration in `apps/studio/test/integration/round-library.e2e.test.ts`.
- [x] T013 [US1] Prove CI-001 by temporarily replacing stored snapshot with current selection, running the targeted test to observe failure, restoring behavior and recording failing test name and output in `specs/065-ai-library-rounds/quickstart.md`.

## Phase 4: US2 — Retain useful generated files (P1)

**Goal**: Admit valid new output atomically without modifying existing entries. **Independent test**: successful mixed batch plus invalid, over-quota and replay cases.

- [x] T014 [P] [US2] Add failing batch decision tests for `data-model.md GeneratedCandidate` duplicate hashes, existing disregarded state, full-batch quota accounting, selection revision on new versus duplicate admission, and unique IDs in `apps/studio/test/domain/library.test.ts`.
- [x] T015 [P] [US2] Add failing generated validation tests including `.json` containing PNG bytes, invalid JSON, binary signatures, text decoding, excluded extensions and human-upload regression in `apps/studio/test/domain/library-file.test.ts`.
- [x] T016 [P] [US2] Add failing fact/use-case tests for missing/corrupt bytes, actual vs reported size, batch validation before admission, quota refusal consuming attempts, retry with reason, exhausted attempts, stale result and replay in `apps/studio/test/app/rounds.test.ts`.
- [x] T017 [US2] Implement extension-specific generated file classification and validation in `apps/studio/src/domain/library-file.ts` without changing existing upload semantics; use the existing content hashing port and compare actual sizes in `apps/studio/src/app/handle-fact.ts`.
- [x] T018 [US2] Implement pure batch admission preserving existing ID/name/state and applying all limits in `apps/studio/src/domain/library.ts`; do not reuse upload reconsideration behavior.
- [x] T019 [US2] Extend `apps/studio/src/app/context.ts` and `apps/studio/src/domain/decisions.ts` so IDs cover the actual batch and effects without the fixed 24-ID exhaustion; retry/failure and complete-batch decision remain deterministic.
- [x] T020 [US2] Extend the `data-model.md LibraryAction.origin` history and event contracts for generated round/version origin, preserving person events, in `apps/studio/src/domain/library.ts`, `apps/studio/src/ports.ts`, `packages/contracts/src/domain/types/studio-facts.ts` and `packages/contracts/test/`; regenerate `packages/contracts/schemas/` with `bun run contracts:export`.
- [x] T021 [US2] Extend shared history and transaction contracts, fake and PostgreSQL adapter for new origin and atomic batch rollback in `apps/studio/src/testing/studio-store.contract.ts`, `apps/studio/src/testing/studio-store.fake.ts`, `apps/studio/src/adapters/postgres-studio-store.ts` and `apps/studio/sql/migrations/003-round-library.sql`.
- [x] T022 [US2] Integrate observation, validation and admission with locked result decision, version, history, events and retries in `apps/studio/src/app/handle-fact.ts`, `apps/studio/src/app/context.ts` and `apps/studio/src/domain/decisions.ts`; no partial writes or duplicate admission on replay.
- [x] T023 [US2] Extend library history response and UI with truthful round origin and remove obsolete warning in `apps/studio/src/app/library.ts`, `apps/studio-web/src/adapters/page/screens/Library.tsx`, `apps/studio-web/src/domain/api.ts` and their tests.
- [x] T024 [US2] Exercise concurrent library changes, quota races, upgrade and rollback against disposable PostgreSQL through `apps/studio/src/testing/studio-store.contract.ts` and `apps/studio/test/integration/library-rounds.test.ts`; test upload and round result competing for the last considered slot in both orders, refusing the second with a quota reason.
- [x] T025 [US2] Prove CI-002 by temporarily permitting duplicate admissions, running the targeted test to observe failure, restoring behavior and recording failing test name and output in `specs/065-ai-library-rounds/quickstart.md`.

## Phase 5: Cross-cutting

- [x] T026 Update `specs/007-studio/contracts/api.md`, `specs/007-studio/contracts/round.md`, `docs/status/build.md` and any other docs left outdated; keep architecture/product descriptions aligned with approved decisions.
- [x] T027 Run scenarios in `specs/065-ai-library-rounds/quickstart.md`, `bun run test`, serialized `bun run test:integration`, `bun run check:fast`, and `bun run check`; visually review screenshots of changed Step, Version, Library and any changed documentation site pages.
- [ ] T028 Immediately before merge run `bun run check` again and paste its summary in the PR while CI is disabled; record unverified items in `specs/065-ai-library-rounds/quickstart.md`.

## Dependencies and parallelism

T001 → T002–T004 → US1 → US2 → cross-cutting. US2 builds on US1 snapshot persistence; each story has its own checkpoint. In US1 T005, T006 and T007 can run in parallel after foundation; in US2 T014–T016 can run in parallel after US1. Coordinate changes to shared domain/store files sequentially. MVP is US1, then demonstrate US2 and all failure paths before delivery.

## Phase 6: Convergence

- [x] T029 CRITICAL Reject a valid result from an in-flight legacy round when its original selection or version manifests are unknown, without recording a version or admitting files, and test the successful-output path per CI-001 and the pre-upgrade in-flight round edge case (contradicts).
- [x] T030 Add and run a disposable pre-upgrade migration scenario preserving versions, reactions, approvals, library history and an in-flight round, verifying legacy unknown versus known-empty snapshots and post-upgrade behavior per FR-007, SC-003 and T004 (partial).

## Follow-ups from review

- [ ] T031 [follow-up] needs decision: cleanup of unreferenced result blobs at `research.md`, raised by `claude-agent/sonnet` (artifact review, rounds 1 and 2); this changes retention outside the feature.
- [ ] T032 [follow-up] needs decision: advance warnings about generated-file quota limits at `contracts/round-library.md`, raised by `claude-agent/sonnet` (artifact review, rounds 1 and 2); this adds a capability beyond result validation.
- [ ] T033 [follow-up] needs decision: renaming or replacing generated library files at `contracts/round-library.md`, raised by `claude-agent/sonnet` (artifact review, rounds 1 and 2); this changes the existing file and retention policy.
- [ ] T034 [follow-up] needs decision: identify the file responsible for a quota failure at `contracts/round-library.md`, raised by `claude-agent/sonnet` (artifact review, round 2); this adds feedback beyond the requested quota reason.
- [ ] T035 [follow-up] needs decision: reconcile the existing person-file fact names with `docs/architecture/studio.md:280-281`, raised by `claude-agent/sonnet` (code review, round 1); those human facts predate this feature.
