# Tasks: Preserve installation databases

## Phase 1: Safe preparation

- [x] T001 Implement `scripts/db-prepare.ts` and remove the destructive command (FR-001–006).
- [x] T002 Update CLI preparation and its fake tests (FR-001–004).
- [x] T003 Test baseline, injected failing baseline, synthetic ordered migrations, failures, unknown state, existing roles, user objects and concurrency on disposable PostgreSQL (FR-001–006; data-model.md).

## Phase 2: Test isolation and safety guard

- [x] T004 Remove supplied test database support, isolate test-only cleanup and update callers and CI; test refusal for missing secret, unowned and non-local targets (FR-007).
- [x] T005 Add a deterministic product-path SQL safety check and planted-violation tests (FR-008).
- [x] T006 Exercise repeat `up` with a data hash, unknown schema refusal and role preservation (FR-001–003).

## Phase 3: Documentation and verification

- [x] T007 Update approved Architecture, Status, root and package agent instructions, contributing guides, verification skill, package SQL comments and package scripts, including the future 039 contract (FR-009–011).
- [x] T008 Prove CI-001–004 by mutation and record evidence.
- [x] T009 Run full synthetic and integration suites, review screenshots of changed pages, converge and model review; record results.

## Follow-ups from review

- [x] T010 Refusal of pending migrations preserves history, data and roles; a failed preparation starts no services (artifact review, round 2).
- [x] T016 [follow-up] high: safety check skips executable TSX and JavaScript files, at scripts/check-database-safety.ts, found by openai/gpt-6.1-sol (code review, round 2); corrected after review by including executable extensions and regression cases. Resolved: the safety check scans executable TSX and JavaScript files, with regression tests.

## Phase 4: Convergence

- [x] T011 Prove repeat `quatilo up` preserves a hash of stored data and unknown schemas leave data and roles untouched (FR-001–003; SC-001–002).
- [x] T012 Test empty database initialization, concurrent preparation, changed history, existing roles and guarded test cleanup refusal (FR-001, FR-003, FR-005, FR-007).
- [x] T013 Record mutation evidence for CI-001–004 and review screenshots of each changed site page (SC-004; constitution VIII).
- [x] T014 Ensure the deterministic check covers all product execution paths and cannot be bypassed by imports from test-only reset helpers (FR-004, FR-008).
- [x] T015 Update remaining current documentation and test tooling that describe external test databases or destructive recreation (FR-007, FR-011).
