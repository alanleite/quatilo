# Tasks: Pull request readiness

**Input**: [spec.md](spec.md), [plan.md](plan.md), [plan-proposal.md](plan-proposal.md)

## Phase 1: Setup

- [x] T001 Reserve branch and worktree and record Alan's approval in `specs/021-pr-merge-state/spec.md` and `plan.md`.

## Phase 2: User Story 1 — readiness without check runs

**Independent test**: a local stand-in refuses check-run requests; reads and decisions follow the approved mapping and existing status and approval rules.

- [x] T002 [US1] Add failing tests for all approved state mappings, null/unknown values, status precedence, timeout, conflict, update and approval in `apps/orchestrator/test/` and `apps/orchestrator/test/integration/`.
- [x] T003 [US1] Adapt readiness and preserve status handling in `apps/orchestrator/src/adapters/github-code-host.ts` and, only if needed, `apps/orchestrator/src/domain/merge.ts`.
- [x] T004 [US1] Keep CodeHost fake, shared contract and local GitHub stand-in aligned in `apps/orchestrator/src/testing/` and `apps/orchestrator/test/integration/`.
- [x] T005 [US1] Verify CI-001 and CI-002 through temporary mutations and restore the code, recording evidence in `specs/021-pr-merge-state/quickstart.md`.

## Phase 3: Cross-cutting

- [x] T006 Update `specs/016-orchestrator/contracts/code-host.md`, `docs/architecture/orchestrator.md`, `docs/status/build.md` and any other outdated docs.
- [x] T007 Run relevant tests and `bun run check`, and review screenshots of each changed site page using the disposable browser pool.
- [x] T008 Run Spec Kit converge, full check, and the two-model code review; handle findings only within scope.

## Dependencies and strategy

T001 precedes artifact review; T002 precedes T003 and T004; T005 and T006 follow implementation; T007 and T008 follow verification. The domain and adapter test additions may be prepared independently, but the single feature is delivered together.
