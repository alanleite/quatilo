# Tasks: Studio HTTP contract tests

**Input**: [spec](spec.md), [plan](plan.md), [research](research.md)

## Phase 1: Setup

- [x] T001 Confirm existing real contract suite in `apps/studio-web/test/integration/studio-api.contract.test.ts`.

## Phase 2: User Story 1 - Detect contract drift

**Goal**: Exercise every client route against Studio and catch essential drift.
**Independent test**: Run the suite against disposable PostgreSQL, including the
negative response-field mutation.

- [x] T002 [US1] Add essential response and request assertions in `apps/studio-web/test/integration/http-contract.test.ts` against the baseline; the existing suite tests bounded incremental streams and cancels them.
- [x] T003 [US1] Exercise successful retry and restart with null note through the client in `apps/studio-web/test/integration/http-contract.test.ts`.
- [x] T004 [US1] Cover 401, 404, 409 and validation refusals through the client in the existing `apps/studio-web/test/integration/studio-api.contract.test.ts`.
- [x] T005 [US1] Complete route-to-test mapping in `specs/042-studio-api-contract-tests/quickstart.md` using its baseline.
- [x] T006 [US1] Prove CI-001 by mutating and restoring one essential response field and recording the failed test in `specs/042-studio-api-contract-tests/quickstart.md`.

## Phase 3: Verification

- [x] T007 Update `docs/status/build.md` and `apps/studio-web/AGENTS.md` and any other outdated docs; review a screenshot of the changed status page.
- [x] T008 Run `bun run docs:check`, `bun run check` and `bun run test:integration`; record timings and outcomes in `specs/042-studio-api-contract-tests/quickstart.md` and the PR.
- [x] T009 Confirm the temporary mutation was restored and no production source or SQL changes remain.
- [x] T010 Record the pre-merge check and Alan approval requirement in `specs/042-studio-api-contract-tests/quickstart.md` and the PR.

## Dependencies & Execution Order

T001 and the coverage baseline precede T002–T004; those can be prepared independently
but share a database harness. T005 is completed and T006 follows implementation.
T007–T009 follow implementation.
T010 documents the maintainer's gate immediately before merge.

## Implementation Strategy

Deliver the one story as the MVP; keep existing tests and behavior intact.

## Follow-ups from review

- [ ] T011 [follow-up] needs decision: add retry and restart refusal cases to the new `apps/studio-web/test/integration/http-contract.test.ts`, raised by claude-agent/sonnet (code review, round 1); existing shared contract tests already cover these refusals.
- [ ] T012 [follow-up] needs decision: share an HTTP assertion helper with the fake contract suite at `apps/studio-web/test/integration/http-contract.test.ts`, raised by claude-agent/sonnet (code review, round 1); this adds a mechanism beyond the test-only scope.
