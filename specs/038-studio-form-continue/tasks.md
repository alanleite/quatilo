# Tasks: Studio forms and unrestricted continuation

**Input**: [spec.md](spec.md), [plan.md](plan.md), [data-model.md](data-model.md)
and [contracts](contracts/studio.md).

## Setup and foundation

- [x] T001 Confirm the existing Studio flow, reaction and request behavior in `apps/studio/src/domain/flow.ts`, `decisions.ts`, `round.ts` and `view.ts`.

## User Story 1: Skill-free form

**Independent test**: Approve a skill-free form and inspect the next round.

- [x] T002 [US1] Add failing validation tests for skill-free steps and read-only acceptance in `apps/studio/test/domain/catalog-flow.test.ts`.
- [x] T003 [US1] Accept a step with no skills while retaining the revision-skill requirement for skill-driven steps in `apps/studio/src/domain/flow.ts`.
- [x] T004 [US1] Test the initial version, absence of a round, inputs, refusals and next step in `apps/studio/test/app/form-step.test.ts`.
- [x] T005 [US1] Implement matching decision and action behavior in `apps/studio/src/domain/decisions.ts` and `apps/studio/src/domain/view.ts`.
- [x] T006 [US1] Test counted approvals, non-counting reactions, edits and re-approval snapshots in `apps/studio/test/app/form-step.test.ts`.
- [x] T007 [US1] Supply counted skill-free approval snapshots without merging in `apps/studio/src/domain/round.ts`, retaining existing audit and skill-driven behavior.

## User Story 2: Default rule

**Independent test**: Omit `rule`, approve as any person, inspect facts and the next step.

- [x] T008 [US2] Test skill/rule combinations, zero minimum, approval facts and stale reactions in `apps/studio/test/domain/catalog-flow.test.ts` and `apps/studio/test/app/form-step.test.ts`.
- [x] T009 [US2] Normalize an omitted rule to one person and no roles in `apps/studio/src/domain/flow.ts`; preserve explicit rules and the positive minimum.
- [x] T010 [US2] Test flow persistence and competing approvals in `apps/studio/test/integration/concurrency.test.ts`, proving exactly one finish.

## User Story 3: Existing skill-driven reviews

**Independent test**: Submit inputs for revision and approve only a later version without inputs.

- [x] T011 [US3] Test skill-driven input review with explicit and default rules in `apps/studio/test/app/steps.test.ts` and `apps/studio/test/app/form-step.test.ts`.
- [x] T012 [US3] Verify a skill-free read-only title source is accepted but supplies no title, and verify existing title and workspace semantics in `apps/studio/test/app/form-step.test.ts`, `apps/studio/test/app/artifact-title.test.ts` and `apps/studio/test/example-workspace.test.ts`.

## Cross-cutting verification and delivery

- [x] T013 Update `specs/007-studio/contracts/` and affected pages including `docs/product/concepts.md`, `docs/product/guarantees.md`, `docs/product/people.md`, `docs/product/workspace.md`, `docs/architecture/decisions.md`, `docs/architecture/studio.md` and `docs/status/`.
- [x] T014 Prove CI-001 with a deliberately broken guard and restored failing test in `apps/studio/test/app/form-step.test.ts`.
- [x] T015 Prove CI-002 with a deliberately broken approval guard and restored failing test in `apps/studio/test/app/form-step.test.ts`.
- [x] T016 Prove CI-003 with deliberately broken snapshot mapping and restored failing test in `apps/studio/test/app/form-step.test.ts`.
- [x] T017 Inspect the unchanged form approval path in `apps/studio-web/src/domain/step-page.ts`, navigate and capture both synthetic step types in the disposable browser pool, and report the API-only form limit and screenshot paths in the PR. Done in PR #77.
- [x] T018 Run focused tests and synthetic full `bun run check` within 480 seconds and record output in the PR. Done in PR #77.
- [x] T019 Complete converge and mandatory code review, and open a Portuguese PR without merging, listing follow-ups and check evidence in `specs/038-studio-form-continue/tasks.md`. Done in PR #77.
- [x] T020 Capture and review every changed site page in `docs/` in the disposable browser pool.

## Dependencies and strategy

T001 precedes the three independent stories. Tests are written before their
implementations. T013–T019 follow implementation, with mutation proofs before
the full check; code review follows convergence and the full check. Different
story tests can be prepared independently, but changes to shared domain files
must be coordinated. User Story 1 is the smallest independently demonstrable
increment; the approved delivery includes all stories.

## Follow-ups from review

- [x] T021 [follow-up] needs decision: allow the web app to approve skill-free input forms at `apps/studio-web/src/domain/step-page.ts:497`, raised by claude-agent/sonnet (artifact review, rounds 1 and 2); changes to the web app are outside this feature. Resolved in PR #119: the web app offers Approve whenever Studio lists it, including skill-free forms.
