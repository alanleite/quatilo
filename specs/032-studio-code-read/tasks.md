# Tasks: Studio rounds read service code

**Input**: [spec](spec.md), [plan](plan.md), [data model](data-model.md), [contract](contracts/access.md)

## Phase 1: Setup

- [x] T001 Prepare `specs/032-studio-code-read/` and the approved architecture text.

## Phase 2: User Story 1 — Ground a round in code

**Goal**: A step's rounds see only requested base-branch code, read-only.
**Independent test**: Dispatch a round and inspect the selected preparations, mounts and resulting artifact.

- [x] T002 [US1] Add failing shared schema tests for duplicate, empty and unsafe service names and mutually exclusive requests, and implement `StepAccess.services` from data-model.md in `packages/contracts/src/domain/runner/step-request.ts`, `packages/contracts/src/domain/types/session-run.ts` and `packages/contracts/test/`; export generated schemas.
- [x] T003 [US1] Add failing parsing and dispatch tests, including false read, empty, duplicate and unsafe names, plus revision and retry requests, in `apps/studio/test/`, then implement step access and round propagation in `apps/studio/src/domain/flow.ts` and `apps/studio/src/domain/round.ts`.
- [x] T004 [US1] Add failing access selection, empty workspace and invalid or unknown service tests asserting `request-invalid` in `apps/runner/test/domain/` and `apps/runner/test/app/code-run.test.ts`; implement validation and layout in `apps/runner/src/domain/code.ts`, `layout.ts` and `apps/runner/src/main.ts`.
- [x] T005 [US1] Extend `apps/runner/src/testing/repositories.contract.ts` to prove base checkout, missing base, inaccessible remote, and absence of Git metadata and credentials using the existing port; run on its fake and local Git adapter.
- [x] T006 [US1] Add failing read-only mount, no-publish, `repository-failed` preparation failure and partial-preparation cleanup tests in `apps/runner/test/app/code-run.test.ts`; assert no Git credentials are mounted, extend `apps/runner/test/integration/run-as-user.test.ts` to verify effective write refusal, and implement preparation and mounts in `apps/runner/src/app/run-step.ts` and `apps/runner/src/domain/container-spec.ts`.
- [x] T007 [US1] Prove CI-001 by breaking each mount and publication guard in `apps/runner/src/`, observing its fast test fail, and restoring both; record evidence in `specs/032-studio-code-read/`.

## Phase 3: Polish

- [x] T008 Update stale `docs/`, `apps/runner/AGENTS.md`, `apps/studio/AGENTS.md` and affected workspace contracts.
- [x] T009 Run fast checks and the existing local Git contract as described in `specs/032-studio-code-read/quickstart.md`.
- [x] T010 Review screenshots of every changed site page and run docs checks for `docs/`.
- [x] T011 Run convergence, full `bun run check` with the specified credentials and model, and record results in `specs/032-studio-code-read/`.
- [x] T012 Run the code review and open the PR without merging; the maintainer repeats the full check right before merge. Done in PR #64.

## Dependencies & Execution Order

T002 precedes T003 and T004; T005 and T006 follow T004; T007 follows T006. T008–T012 follow the implementation. The schema and Studio test designs can be prepared independently, but this is one complete MVP story.

## Follow-ups from review

- [ ] T013 [follow-up] needs decision: validate selected service ids when Studio loads a flow, rather than only at the Runner, at `apps/studio/src/domain/flow.ts`; raised by claude-agent/sonnet (code review, round 1); this changes when a flow is refused.
- [ ] T014 [follow-up] needs decision: consolidate read-only and writable repository-list serialization at `apps/runner/src/app/run-step.ts`; raised by claude-agent/sonnet (code review, round 1); this is a refactoring beyond the requested behavior.
