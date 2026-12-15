---

description: "Tasks for clear feedback after a reaction (011)"
---

# Tasks: Clear feedback after a reaction

**Input**: `specs/011-reaction-feedback/spec.md` and `plan.md`

**Tests**: Fast tests with `bun run test:fast`; the API contract on Studio over PostgreSQL under `test/integration/`; `bun run check` is the final gate. Screenshots run outside the check, in the disposable browsers.

## Phase 1: Studio

- [x] T001 [US1] No-op for an identical reaction in `react` (`apps/studio/src/domain/decisions.ts`), after the existing checks (FR-001 to FR-003)
- [x] T002 [US1] Tests in `apps/studio/test/app/steps.test.ts`: a repeated reaction records no reaction and no fact; changing the reaction, an input or the roles records a new one

## Phase 2: Web app

- [x] T003 [US1] The fake Studio API ignores an identical reaction (`apps/studio-web/src/testing/studio-api.fake.ts`); the contract suite checks it on the fake and on Studio (FR-008)
- [x] T004 [US2] `feedback` and button labels in `stepPage` (`apps/studio-web/src/domain/step-page.ts`) with domain tests (FR-004 to FR-007)
- [x] T005 [US2] `RulePanel` shows the feedback and labels (`apps/studio-web/src/adapters/page/screens/Step.tsx`); fixtures and render tests for each state

## Phase 3: Docs and evidence

- [x] T006 Docs: "Reaction" in `docs/architecture/studio.md`, React in `specs/007-studio/contracts/api.md`, `docs/status/build.md`
- [x] T007 Screenshots of each step-page state in the disposable browsers, reviewed
- [x] T008 Code review round (quatilo-review) and `bun run check`

## Follow-ups from review

- [ ] T009 [follow-up] needs decision: a distinct text instead of "Nothing is missing." when the rule is met on an open step at apps/studio-web/src/domain/step-page.ts:281, raised by claude-agent/sonnet (code review, round 1); out of scope, since Studio starts a round or finishes the step in the same decision that meets the rule, so an open step whose rule is met is not read today
