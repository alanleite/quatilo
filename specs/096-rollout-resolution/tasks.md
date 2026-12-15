# Tasks: Resolve held rollout executions

## Phase 1: Setup

- [x] T001 Specify and plan the extension using the existing Studio and Orchestrator resolution path.

## Phase 2: Resolve and release an execution

- [x] T002 [US1] Extend Studio's resolution decision and view; prove authorization, duplicate refusal and a new request after rejection using existing wait facts.
- [x] T003 [US1] Extend Orchestrator resolution; prove both recovery/acknowledgement orders, stale-request rejection, replay and changed-role refusal, retaining the ordinary merge-stop tests.
- [x] T004 [US1] Render the resolution action and explanation in Studio web, with deterministic render coverage.
- [x] T005 [US1] Exercise absent resources and external merge in the focused integration journey; check archive, resolved state and history, merge count and absence of admission. The use-case race test covers missing configuration. Preserve the existing independent-work archive checks.

## Phase 3: Converge

- [x] T006 Update Orchestrator and Studio architecture, Build status and Studio API/Orchestrator fact documentation.
- [x] T007 Run mutation evidence, focused integration, visual review, synthetic check and convergence.

## Dependencies & Execution Order

T002 and T003 share the causation contract. T004 uses the resulting Studio view; T005 proves the connected behavior. T006 and T007 close verification.
