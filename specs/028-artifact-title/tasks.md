# Tasks: Artifact title

**Input**: [spec.md](spec.md), [plan.md](plan.md), [data-model.md](data-model.md), [contracts/](contracts/)

## Phase 1: Setup

- [x] T001 Confirm the scope and existing contracts in `specs/007-studio/contracts/`

## Phase 2: Foundation

- [x] T002 Test persistence and rollback through the shared suite in `apps/studio/src/testing/studio-store.contract.ts`, run by `apps/studio/test/` and `apps/studio/test/integration/`
- [x] T003 Add artifact title persistence and override flag to `apps/studio/sql/schema.sql`, `apps/studio/src/domain/run.ts`, `apps/studio/src/adapters/postgres-studio-store.ts`, and `apps/studio/src/testing/studio-store.fake.ts`, with `data-model.md Artifact.title` and `data-model.md Artifact.titleEditedByPerson` constraints

## Phase 3: User Story 1 — generated title

**Independent test**: Record a version with the designated title and read list and detail, including null and later versions.

- [x] T004 [US1] Add failing flow declaration and field-validation tests in `apps/studio/test/domain/`
- [x] T005 [US1] Parse and validate the flow title source in `apps/studio/src/domain/flow.ts`, implementing `data-model.md Flow title source.title`
- [x] T006 [US1] Add failing version/title and API view tests in `apps/studio/test/`
- [x] T007 [US1] Decide title updates during version recording in `apps/studio/src/domain/decisions.ts` and expose title in `apps/studio/src/domain/view.ts`
- [x] T008 [US1] Add the title field and instructions in `examples/workspace/flows/idea.yaml` and `examples/workspace/.opencode/skills/structure-idea/SKILL.md`; update `apps/studio/test/example-workspace.test.ts`

## Phase 4: User Story 2 — person rename

**Independent test**: Rename as a signed-in person, inspect activity, then produce another version and check the human title persists.

- [x] T009 [US2] Add failing rename authorization, validation, actor, activity, race and rollback tests in `apps/studio/test/`
- [x] T010 [US2] Define and export the person title-change fact in `packages/contracts/src/domain/types/studio-facts.ts`, then generate `packages/contracts/schemas/`
- [x] T011 [US2] Implement rename decisions and `data-model.md Person title change` validation in `apps/studio/src/domain/` and authenticated routing/use case in `apps/studio/src/app/`
- [x] T012 [US2] Project title-change activity through `apps/studio/src/domain/artifact-events.ts`; the generic projector in `apps/studio/src/app/project-fact.ts` handles this artifact fact

## Phase 5: User Story 3 — execution association

**Independent test**: Project matching and unmatched PR-ready events and check only supported execution associations appear.

- [x] T013 [US3] Add matching, missing, ambiguous, cross-artifact and replay tests in `apps/studio/test/app/artifact-events.test.ts` and `apps/studio/src/testing/artifact-events.contract.ts`
- [x] T014 [US3] Add the transaction-scoped lookup to `apps/studio/src/ports.ts` and shared contract suite `apps/studio/src/testing/artifact-events.contract.ts`, implementing `data-model.md Execution correlation`
- [x] T015 [US3] Implement lookup in `apps/studio/src/testing/artifact-events.fake.ts` and `apps/studio/src/adapters/postgres-artifact-events.ts`; run the contract on fake and PostgreSQL
- [x] T016 [US3] Correlate facts in `apps/studio/src/app/project-fact.ts` and project the identifier in `apps/studio/src/domain/artifact-events.ts`

## Phase 6: Cross-cutting

- [x] T017 Update `specs/007-studio/contracts/api.md`, `specs/007-studio/contracts/workspace.md`, `docs/architecture/studio.md`, `docs/product/workspace.md` and `docs/status/build.md`; explain unresolved or ambiguous PR execution links in `docs/architecture/studio.md` and update any other outdated docs
- [x] T018 Prove CI-001 and CI-002 by breaking each guard temporarily, observing its test fail and restoring it; record evidence in `specs/028-artifact-title/quickstart.md`
- [x] T019 Run the quickstart tests, explicitly verify the `apps/studio-web` typecheck and tests, and visually review each changed site page from `specs/028-artifact-title/quickstart.md`
- [x] T020 Run `bun run check` and record summarized output for the PR in `specs/028-artifact-title/quickstart.md`
- [x] T021 After converge and full check, run code review per `specs/028-artifact-title/plan.md`, then open the PR without merging; rerun the full check immediately before any later merge

## Dependencies and strategy

T001–T003 precede the stories. US1 provides the MVP; US2 builds on the artifact state and US3 is independent. T017–T021 follow all stories. Tests precede implementation within each story. Independent tests and documentation preparation can run in parallel when they touch different files.

## Follow-ups from review

- [ ] T022 [follow-up] needs decision: bound and normalize title text at `apps/studio/src/domain/api.ts`, raised by claude-agent/sonnet (code review, round 1); adds validation rules outside the agreed behavior.
- [ ] T023 [follow-up] needs decision: rate-limit title edits at `apps/studio/src/domain/api.ts`, raised by claude-agent/sonnet (code review, round 1); adds a new capability.
- [ ] T024 [follow-up] needs decision: allow a person to clear the override and restore AI titles at `apps/studio/src/domain/decisions.ts`, raised by claude-agent/sonnet (code review, round 1); adds a new capability.
- [ ] T025 [follow-up] needs decision: record a separate fact for AI title updates at `apps/studio/src/domain/decisions.ts`, raised by claude-agent/sonnet (code review, round 1); adds a new event beyond version recording.
