# Tasks: Extensible Fields and Visual Review

**Input**: Design documents from `specs/062-extensible-review/`.

## Phase 1: Setup

- [x] T001 Create the feature worktree from the approved Studio design and locate the spec with `.specify/feature.json`.

## Phase 2: Foundation

- [x] T002 Add the ordered nullable anchor migration in `apps/studio/sql/migrations/` and register it in `scripts/db-prepare.ts`; update the migration expectation in `apps/cli/test/integration/app-up.test.ts`.

## Phase 3: User Story 1 — Structured fields

**Independent test**: Validate and round-trip a custom structured field, then change the catalog and save against the recorded rules.

- [x] T003 [US1] In `apps/studio/test/` and `test/app/`, test supported keywords, both extra-property policies, unsupported forms, old and new descriptors, bounds, empty and filled values, catalog-independent writes, original JSON in reactions, and refusal of JSONB-incompatible strings.
- [x] T004 [US1] Add the strict self-contained schema descriptor and generic limits in `apps/studio/src/domain/catalog.ts` and `value-schema.ts`; store and apply `data-model.md RecordedField.valueType` for declared and AI-written fields in `fields.ts`, `flow.ts` and `decisions.ts`.
- [x] T005 [US1] Use JSON-capable drafts in `apps/studio-web/src/domain/fields.ts` and the field component callbacks in `apps/studio-web/src/adapters/page/fields.tsx` and `screens/Step.tsx`; keep primitive editor behavior and prove structured saves via the normal reaction flow.
- [x] T006 [US1] Prove CI-001 with deliberately bypassed recorded schema validation and restore it; record the failing assertion in `specs/062-extensible-review/quickstart.md` or the PR.

## Phase 4: User Story 2 — Anchored comments

**Independent test**: Read back an ordinary and anchored comment, including in revision history, and refuse a missing path or oversize anchor.

- [x] T007 [US2] Test missing field, stale version, file present only on another version, non-object data, 4 KiB boundary, invalid Unicode and current, historical and round readback in `apps/studio/test/app/`; prove ordinary and anchored storage with valid Unicode using `apps/studio/src/testing/studio-store.contract.ts`.
- [x] T008 [US2] Thread and validate `data-model.md Comment.anchor` in `apps/studio/src/domain/api.ts`, `decisions.ts`, `run.ts`, `view.ts` and `round.ts`, plus `apps/studio/src/app/operations.ts` and `apps/studio/src/adapters/postgres-studio-store.ts`.
- [x] T009 [US2] Extend the shared comment shape and write in `apps/studio-web/src/domain/api.ts`, `src/ports.ts`, `src/adapters/http-studio-api.ts` and `src/testing/studio-api.fake.ts`; exercise them in `src/testing/studio-api.contract.ts`.
- [x] T010 [US2] Prove CI-002 with a deliberately disabled file membership check and restore it; record the failure in the PR.

## Phase 5: User Story 3 — Static HTML mockup

**Independent test**: Open a version's static HTML, add a pin and a plain comment, then verify live and history previews, refusal and isolation.

- [x] T011 [US3] Add the authenticated version-file read to the StudioApi port, HTTP adapter and fake in `apps/studio-web/src/`, with the existing text relay for standalone; test the real route and expected refusal in `src/testing/studio-api.contract.ts`.
- [x] T012 [US3] Add `parse5` to `apps/studio-web/package.json` and the lockfile and parse static HTML in `apps/studio-web/src/adapters/page/mockup-document.ts`. Test metadata and navigation, unsupported elements and attributes, CSS policy and inert raw-text handling under `test/integration/`. Interpret `data-model.md MockupPoint.data` and `data-model.md MockupField.value`, including mismatched files, in `apps/studio-web/src/domain/mockup.ts` with synthetic tests in `test/domain/mockup.test.ts`.
- [x] T013 [US3] Render the sandboxed component with host-side point and pin controls in `apps/studio-web/src/adapters/page/`, wired through `fields.tsx`, `screens/Step.tsx` and `screens/Version.tsx` with the existing composer. Use server-returned actions to enable writing. Cover missing content, old pins on same-path versions, version changes during composition and viewport stability in page tests and the disposable browser.
- [x] T014 [US3] Add `mockup` to `examples/workspace/catalog.yaml`, update the context provided to rounds in `examples/workspace/round.md`, and verify `apps/studio/test/example-workspace.test.ts`.
- [x] T015 [US3] Prove CI-003 with a deliberately disabled preview policy in a local synthetic fixture, then restore the policy and verify it in a disposable browser; record results and capture the changed screens.

## Phase 6: Documentation and Verification

- [x] T016 Update `specs/007-studio/contracts/{api,round,workspace}.md`, `docs/status/build.md` and any affected docs; capture and review changed site pages.
- [x] T017 Run `bun run check:fast`, `bun run check`, and queued `bun run test:integration`; record evidence and any known gaps.
- [x] T018 Converge the implementation against this spec, run the prescribed code review and open the unmerged PR with results. A future merge requires a fresh `bun run check` and maintainer approval.

## Dependencies & Execution Order

T002 precedes PostgreSQL anchor tests; US1 and US2 can be exercised independently. US3 consumes the file and anchor contract from US2 and the catalog-backed component map from US1. T003, T007, T011 and T012 identify the regression tests to establish before their corresponding behavior is completed. Finish by verifying all three stories on the same branch.

## Follow-ups from review

- [ ] T019 [follow-up] needs decision: add preview file size or charset limits at `contracts/studio.md` (Sonnet, artifact rounds 1 and 2); this is beyond the static preview contract.
- [ ] T020 [follow-up] needs decision: impose anchor nesting and per-field comment or pin count limits at `data-model.md` (Sonnet, artifact rounds 1 and 2); this adds independent scope beyond the anchor byte limit.
- [ ] T021 [follow-up] needs decision: support schema-valued `additionalProperties` at `contracts/studio.md` (Sonnet, artifact round 2); the initial subset only needs boolean handling.
- [ ] T022 [follow-up] needs decision: constrain an anchor's file to one designated by its field at `apps/studio/src/domain/decisions.ts:639` (Sonnet, code round 1); the contract currently allows any file of the exact version.
- [ ] T023 [follow-up] needs decision: validate mockup coordinates in Studio at `apps/studio/src/domain/api.ts:112` (Sonnet, code round 1); server interpretation would change the opaque-anchor contract.
- [ ] T024 [follow-up] needs decision: refuse PostgreSQL-incompatible JSON strings in legacy simple-type values at `apps/studio/src/domain/json.ts` (Sonnet, code round 2); this predates schemas and changes legacy validation behavior.
