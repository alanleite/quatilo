# Tasks: Experiment providers

**Input**: [spec](spec.md), [plan](plan.md), [data model](data-model.md), [contract](contracts/experiments.md), [research](research.md)

## Phase 1: Setup

- [x] T001 Fetch and rebase onto `origin/045-orchestrator-plugins-base` after its PR opens; inspect `specs/045-orchestrator-plugins-base/` and `packages/contracts/src/testing/`, then revise provisional paths and contracts here.
- [x] T002 Run the Spec Kit analysis and authorized `quatilo-review` pre-implementation review on `specs/051-orchestrator-plugin-experiments/`, incorporating permitted findings.

## Phase 2: Foundation

- [x] T003 Identify the final generic kit and host in `packages/contracts/src/testing/` and `apps/orchestrator/src/`, and determine the provider module path without depending on other capability branches.
- [x] T004 Add request validation in `packages/contracts/src/domain/capabilities.ts` for data-model.md Experiment.name, Experiment.variants, Assignment.subject and ConfigurationOperation.id, with failure tests in `packages/contracts/test/`.

## Phase 3: User Story 1 — Configure and assign

**Independent test**: Run the same experiment suite against three providers, including repeated assignments after disk-provider restart.

- [x] T005 [US1] Define experiment conformance cases in `packages/contracts/src/testing/`, including stable test vectors, configure, changed configure with new id and old operation observation, identity, repeatability, invalid input and unchecked-variant rejection.
- [x] T006 [US1] Implement pure deterministic allocation without runtime crypto in the experiment provider's `src/domain/` with tests in its `test/`; validate data-model.md Assignment.variant and ordered configuration against known variants.
- [x] T007 [US1] Implement the memory fake in the provider module's `src/testing/` and run the common suite in its `test/`.
- [x] T008 [US1] Implement the disk-backed provider outside the company workspace in the provider module's `src/adapters/`, with a declared directory variable; run the same suite in its `test/integration/` on a temporary directory and restart process, and test missing directory, corrupt state and write failure hold rather than default success.
- [x] T009 [US1] Implement a separate network-free external-service mock in the provider module's `src/adapters/` and run the same suite in its `test/integration/`.
- [x] T010 [US1] Wire provider entrypoints through the 045 host protocol and test selected workspace packages through `apps/orchestrator/test/integration/`.

## Phase 4: User Story 2 — Safe uncertainty

**Independent test**: Inject hostile responses through the host without relying on a real service and assert no success.

- [x] T011 [US2] Add host tests in `apps/orchestrator/test/capability-plugins.test.ts`, `apps/orchestrator/test/experiment-guard.test.ts` and `apps/orchestrator/test/integration/experiment-simulator.contract.test.ts` for error, timeout, absence, late, future, unknown, malformed, wrong identity and out-of-configuration assignments, including data-model.md Observation.observedAt; test now, exactly maximum age and one unit beyond the caller-provided maximum.
- [x] T012 [US2] Enforce safe interpretation, membership and ordered configuration against independently known inputs in `apps/orchestrator/src/domain/capability-plugins.ts`; guard a configure while an earlier operation on the same experiment remains unresolved, including when a different identifier is supplied, with no provider-decided launch outcome.
- [x] T013 [US2] Add reconciliation scenarios to `packages/contracts/src/testing/` and `apps/orchestrator/test/experiment-guard.test.ts` for lost response, unknown operation, replay, conflicting identifier and a replacement configuration with a new identifier while the first outcome is unknown, and implement data-model.md ConfigurationOperation.id and ConfigurationOperation.state in each provider and host guard.
- [x] T014 [US2] Test absent package and incorrect version against the actual foundation host in `apps/orchestrator/test/integration/`; reuse existing tests if they prove the cases.
- [x] T015 [US2] Prove CI-001 by breaking the safety check, seeing its test fail and restoring it; record evidence in `specs/051-orchestrator-plugin-experiments/quickstart.md`.
- [x] T016 [US2] Prove CI-002 by breaking reconciliation protection, seeing its test fail and restoring it; record evidence in `specs/051-orchestrator-plugin-experiments/quickstart.md`.

## Phase 5: Polish and delivery

- [x] T017 Update affected English `docs/architecture/`, `docs/product/` and `docs/status/` pages without claiming launch or vendor integration exists.
- [x] T018 Review screenshots of every changed `docs/` page with the browser-pool skill and retain proof.
- [ ] T019 Run `bun run check:fast`, `bun run check` and `bun run test:integration`; record actual times and results in `specs/051-orchestrator-plugin-experiments/quickstart.md`.
- [x] T020 Run Spec Kit converge and the authorized post-converge `quatilo-review` round on `specs/051-orchestrator-plugin-experiments/`; incorporate permitted findings and rerun affected checks. Done: recorded in `analysis.md`.
- [x] T021 Open a PR based on `045-orchestrator-plugins-base`, link the base PR, record decisions as proposals and include check, integration, visual and review evidence in its body. Done in PR #86.

## Dependencies and strategy

T001 precedes T002 and all implementation. T003–T004 precede both stories; US1 and US2 can be tested independently through the same host and contract. Within US1, the disk and mock implementations can proceed independently after T005–T007. US2 safety tests precede fixes. Deliver US1 as the smallest working simulator, then US2 before delivery; both are required for the PR. Phase 5 follows both. Exact provider paths must be finalized in T001 because the base is not final.

## Follow-ups from review

- [ ] T022 [follow-up] exception pending the maintainer's decision: high: unresolved operation state lacks a specified durable pre-dispatch record and crash recovery, violating constitution IV at `plan.md` Structure Decision, found by openai/gpt-6.1-sol and claude-agent/sonnet (artifact review, round 2).
- [ ] T023 [follow-up] high: disk key encoding and collision rules are unspecified for untrusted names at `data-model.md` Experiment.name, found by claude-agent/sonnet (artifact review, round 2).
- [ ] T024 [follow-up] medium: an interrupted disk provider can leave a lock that holds subsequent observation at `apps/orchestrator/src/adapters/experiment-simulator.ts`, found by claude-agent/sonnet (code review, round 1); time-based lock removal cannot prove another writer has stopped.
