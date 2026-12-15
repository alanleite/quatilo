# Tasks: Step input review

**Input**: `specs/025-step-input-review/spec.md` and `plan.md`

## Phase 1: Setup

- [x] T001 Confirm the feature worktree and Bun dependencies in `AGENTS.md`.

## Phase 2: Foundational

- [x] T002 Specify the action and version contracts in `specs/007-studio/contracts/api.md`, `workspace.md` and `round.md`.

## Phase 3: User Story 1 — Submit answers before approval

**Independent test**: Submit a version's inputs, record its revision, then
approve the read-only version under the existing role rule.

- [x] T003 [US1] Add failing gate, required-input, rule and hash-exclusion tests in `apps/studio/test/app/steps.test.ts` and `apps/studio/test/domain/fields.test.ts`.
- [x] T004 [US1] Enforce field-based actions and server refusal in `apps/studio/src/domain/view.ts` and `apps/studio/src/domain/decisions.ts`.
- [x] T005 [US1] Require a revision skill on every step and validate declared editable-to-read-only changes in `apps/studio/src/domain/flow.ts` and `apps/studio/src/domain/fields.ts`.
- [x] T006 [US1] Test competing submissions, stale writes, invalid output and an interrupted round with preserved snapshots and recovery in `apps/studio/test/integration/concurrency.test.ts` and `apps/studio/test/integration/rounds.test.ts`.
- [x] T007 [US1] Prove CI-001 by breaking the gate in `apps/studio/src/domain/decisions.ts`, running its test, observing failure and restoring it.
- [x] T008 [US1] Prove CI-002 by breaking role or count enforcement in `apps/studio/src/domain/rule.ts`, running its test, observing failure and restoring it.

## Phase 4: User Story 2 — Structure form answers

**Independent test**: Send an idea or fix form and inspect its one resulting
version and the approved content received by the next step.

- [x] T009 [US2] Add form revision skills and update declarations in `examples/workspace/flows/idea.yaml` and `examples/workspace/flows/fix.yaml`.
- [x] T010 [US2] Use submitted snapshots and approved fields in `examples/workspace/round.md` and the bet-cycle skills under `examples/workspace/.opencode/skills/`.
- [x] T011 [US2] Before T009 and T010, add tests for submitted snapshots, approved fields and skill instructions in `apps/studio/test/app/round-request.test.ts`, `apps/studio/test/example-workspace.test.ts` and `apps/studio/test/integration/studio.e2e.test.ts`.

## Phase 5: User Story 3 — Follow the review

**Independent test**: Submit one of two required reactions and verify sender
and remaining progress without a comment starting a round.

- [x] T012 [US3] Update action and sender display in `apps/studio-web/src/domain/step-page.ts` and `apps/studio-web/src/adapters/page/screens/Step.tsx`.
- [x] T013 [US3] Before T012 and T014, test and align the fake, StudioApi contract suite and rendering in `apps/studio-web/src/testing/studio-api.fake.ts`, `apps/studio-web/src/testing/studio-api.contract.ts` and `apps/studio-web/test/integration/page.test.tsx`.
- [x] T014 [US3] Use approved fields for finished content in `apps/studio-web/src/domain/cycle.ts`.
- [x] T015 [US3] Capture and inspect input and completed screens in the disposable browser pool, keeping the captures outside the repository.

## Phase 6: Polish and evidence

- [x] T016 Update all outdated site and status text in `docs/` and Studio contracts in `specs/007-studio/contracts/`; verify whether changes to Guarantees affect the constitution.
- [x] T017 Run an intermediate `bun run check` with the requested credentials and fallback model.
- [x] T018 Review all changed site pages visually in the disposable browser pool and run `bun run docs:check` for `docs/`.
- [x] T019 Run `/speckit.converge`, the required code review and open a PR without merging, recording skill-slot rationale in `specs/025-step-input-review/`. Done in PR #56.
- [x] T020 Before merge, run the full `bun run check` locally and paste the summary in the PR; the lead owns the merge. Done in PR #56.

## Dependencies and execution order

T001 → T002 → US1 → US2 and US3 → polish. Tests precede the implementation
they cover. Independent workspace and web tests may run in parallel after US1.
US1 is the MVP; each story has its independent test above.

## Phase 7: Convergence

- [x] T021 Cover every combination of declared or added, optional or required, and empty or filled editable field in deterministic approval-refusal tests per SC-001 (partial).
- [x] T022 Cover submission, a revised version that still has an input, another submission, and final approval under the rule in a deterministic test per SC-002 (partial).
