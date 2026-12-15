# Tasks: Launch capability evidence

**Input**: `specs/059-real-launch/spec.md`, `plan.md`, `research.md`, `data-model.md`, `contracts/capabilities.md`

## Phase 1: Setup

- [x] T001 Inventory existing capability operations and contract tests in `packages/contracts/src/domain/capabilities.ts` and `apps/orchestrator/src/testing/`.

## Phase 2: Foundational contracts

- [x] T002 Add failing schema and legacy-compatibility tests for data-model.md ResourceQuery in `packages/contracts/test/`.
- [x] T003 Define identity-qualified existence operations and responses in `packages/contracts/src/domain/capabilities.ts`.
- [x] T004 Add failing validation tests for data-model.md ExperimentConfiguration and data-model.md FlagTargeting in `packages/contracts/test/`.
- [x] T005 Define enriched experiment configuration and flag targeting schemas in `packages/contracts/src/domain/capabilities.ts`, preserving legacy calls.
- [x] T006 Add failing validation tests for data-model.md MetricObservation in `packages/contracts/test/`, including enriched service-wide calls refusing legacy responses.
- [x] T007 Define group identity and evidence schemas in `packages/contracts/src/domain/capabilities.ts`, requiring enriched evidence only for enriched calls.

## Phase 3: User Story 1 — Provider evidence of existence (P1)

**Independent test**: Ask each simulator for present, absent and unknown resources and reject mismatched or malformed responses.

- [x] T008 [US1] Extend fake and adapter conformance coverage for resource existence in `packages/contracts/src/testing/flags.contract.ts` and `apps/orchestrator/src/testing/metrics-provider.contract.ts`.
- [x] T009 [US1] Extend the flag simulation domain, fake and stores in `packages/orchestrator-plugin-flags/src/` and `packages/orchestrator-plugin-flags-mock/src/`, preserving their existing disk formats and contract tests.
- [x] T010 [US1] Implement metric existence in `apps/orchestrator/src/domain/metrics-scenario.ts`, `examples/metrics-disk/index.js` and `examples/metrics-mock/index.js`, with their existing contract and integration suites.
- [x] T011 [US1] Add failing host tests, then validate identity and freshness of existence responses in `apps/orchestrator/src/domain/capability-plugins.ts` and `apps/orchestrator/test/`.

## Phase 4: User Story 2 — Fixed split and group evidence (P1)

**Independent test**: Configure an unequal split and targeting, replay stable subject assignments, and reject incorrect or inadequate group observations.

- [x] T012 [US2] Extend the existing experiment contract suite for split, targeting, operation identity, stable assignments, refusing changes while active, reconcilable end and a new configuration only after confirmed end in `packages/contracts/src/testing/experiment-simulator.contract.ts`.
- [x] T013 [US2] Implement split and target simulation in `apps/orchestrator/src/domain/experiment-simulation.ts` and `apps/orchestrator/src/adapters/experiment-simulator.ts`, with fast and disk integration contract tests.
- [x] T014 [US2] Extend flag conformance, fake and both simulation adapters for experiment and variant targeting in `packages/contracts/src/testing/flags.contract.ts`, `packages/orchestrator-plugin-flags/` and `packages/orchestrator-plugin-flags-mock/`.
- [x] T015 [US2] Extend metric group and evidence matching and the simulation providers in `apps/orchestrator/src/domain/metrics-scenario.ts`, `apps/orchestrator/src/testing/metrics-provider.contract.ts`, `examples/metrics-disk/index.js` and `examples/metrics-mock/index.js`, including missing, unknown and wrong-rule evidence.
- [x] T016 [US2] Add failing host tests, then enforce full group, service-wide evidence, rule and configuration identity at `apps/orchestrator/src/domain/capability-plugins.ts` and `apps/orchestrator/test/`, including stale, future, wrong-target, wrong-rule and missing fields.
- [x] T017 [US2] Add failing fast/integration tests, then preserve reconciliation of enriched uncertain effect requests in `apps/orchestrator/src/adapters/capability-plugins.ts` and its tests.

## Phase 5: Verification and delivery

- [x] T018 Run `bun run contracts:export` and `bun run contracts:check`, and update related contract docs in `specs/059-real-launch/contracts/` and `specs/016-orchestrator/contracts/` where affected.
- [x] T019 Update `docs/status/build.md` and every affected architecture or agent guidance page; review confirmed `apps/orchestrator/AGENTS.md` needs no change. Capture and review every changed site page in the disposable browser pool.
- [x] T020 Prove CI-001 by breaking group/evidence validation, running the focused test to observe failure, restoring it and recording output in `specs/059-real-launch/`.
- [x] T021 Prove CI-002 by breaking targeting/configuration validation, running the focused test to observe failure, restoring it and recording output in `specs/059-real-launch/`.
- [x] T022 Run the focused tests in `specs/059-real-launch/quickstart.md`, `bun run check:fast`, `bun run check`, and serialized `bun run test:integration`; record evidence.
- [x] T023 After `/speckit.converge`, run the required two-model code review on the completed diff; address in-scope findings according to `quatilo-review` and run checks again.
- [x] T024 Open the first stacked PR without merging, with test results, simulation limits and the planned remaining stack. Done in PR #101.

## Dependencies & Execution Order

T001 precedes T002–T007. The existence and enriched-evidence work can proceed after their respective schemas; host validation follows provider contracts. Verification follows all stories. No production launch is activated by this slice. Later slices depend on this one and receive their own feature artifacts and review gates.

## Implementation Strategy

Tests fail first, then implement and verify the smallest provider-boundary change. The broader scenarios in `spec.md` are implemented in the later stacked slices described in `plan.md`.

## Phase 6: Convergence

- [x] T025 Verify reconciled experiment split and flag target against the complete original intent through the actual host, including wrong configuration and uncertain outcomes, per FR-005 and CI-002 (partial).
- [x] T026 Distinguish observed experiment end from a configuration result through the actual host, and test unknown, wrong-kind and confirmed ended outcomes, per FR-005 (partial).
- [x] T027 Reject an evidence window ending after the post-response clock and test the equal boundary, per FR-009 and CI-001 (contradicts).
- [x] T028 Test an experiment assignment together with the bound simulated flag target, and reject a mismatch, per SC-000 (partial).

## Phase 7: Convergence

- [x] T029 Refuse confirmation of a superseded experiment split or end in enriched reconciliation, while retaining legacy reads, and prove it against the fake and disk/hosted providers, per FR-005 and T025–T026 (partial).

## Phase 8: Convergence

- [x] T030 Refuse confirmation of superseded split and end effects on direct retry without reapplying them; test both sequences across fake and disk/hosted providers, per FR-005 and T025–T026 (partial).

## Follow-ups from review

- [ ] T031 [follow-up] needs decision: distinguish detected anomalies from unknown evidence at `apps/orchestrator/src/domain/capability-plugins.ts`, raised by claude-agent/sonnet (code review, rounds 1 and 2); exposing a new result category changes the provider boundary beyond this slice.
