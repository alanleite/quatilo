# Tasks: Independent test suites

## Phase 1: Setup

- [x] T001 Inventory test paths and infrastructure access in `scripts/`, `apps/` and `packages/`.

## Phase 2: Foundation

- [x] T002 Test deterministic, exhaustive suite partition and infrastructure guard in `scripts/`.
- [x] T003 Implement test discovery, classification and guard in `scripts/`.

## Phase 3: User Story 1 — independent local gate

**Independent test**: Run the gate with no network and no Docker socket.

- [x] T004 [US1] Move database-connection failure cases into integration in `scripts/db-recreate.test.ts` and `packages/fact-log/test/integration-suite.test.ts`.
- [x] T005 [US1] Run the synthetic suite in `package.json` and `scripts/check.ts`, preserving the existing fast hook.
- [x] T006 [US1] Prove CI-001 by planting direct infrastructure use in synthetic fixtures and observing guard failure.
- [x] T007 [US1] Run and time the entire `bun run check` in a prepared offline Linux container without Docker.

## Phase 4: User Story 2 — integration and CI

**Independent test**: Run the integration suite on its own and inspect the disabled workflow.

- [x] T008 [US2] Run only integration files via `scripts/synthetic-session/run.ts` and `package.json`, with a time budget.
- [x] T016 [US2] Test missing Docker or session image fails the integration command in `scripts/integration/`.
- [x] T009 [US2] Prove CI-002 by omitting a discovered integration file and observing partition-test failure.
- [x] T010 [US2] Run and time integration once and record counts.
- [x] T011 [US2] Run both suites in `.github/workflows/check.yml`, retain disabled status and test the workflow in `scripts/ci.test.ts`.

## Phase 5: Cross-cutting

- [x] T012 Update `AGENTS.md`, `docs/contributing/`, `docs/status/`, the draft `.specify/memory/constitution.md` and `.opencode/skills/quatilo-review/SKILL.md`, including authorization for resolved review models; do not commit the amendment before approval.
- [x] T013 Run `bun run check`, review screenshots of changed site pages and record evidence in `specs/980-test-suite-isolation/`.

## Dependencies and strategy

T001–T003 establish classification; T004–T007 and T008–T011 can then proceed
independently. T012–T013 follow both; convergence and review follow implementation, before the maintainer decision and PR. Start with the independent local gate.

## Follow-ups from review

- [ ] T017 [follow-up] needs decision: support a gate without Git at `specs/980-test-suite-isolation/plan.md`, raised by openai/gpt-6.1-sol (artifact review, round 1); the supplied proof environment explicitly includes Git, whereas the architecture describes sessions without Git.
