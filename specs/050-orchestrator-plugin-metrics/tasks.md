# Tasks: Metrics provider

**Input**: [spec](spec.md), [plan](plan.md), [data model](data-model.md), [contract](contracts/metrics.md)

## Phase 1: Setup

- [x] T001 Rebase on `origin/045-orchestrator-plugins-base` after the base PR opens, install dependencies and reconcile the actual host and kit in `specs/050-orchestrator-plugin-metrics/plan.md`.
- [x] T002 Run the required `/speckit.analyze` review under `quatilo-review` before implementation for `specs/050-orchestrator-plugin-metrics/`.

## Phase 2: Foundation

- [x] T003 Test valid request windows and `refuse` / `invalid-request` for empty or reversed windows through `apps/orchestrator/test/integration/capability-plugins.contract.test.ts` (data-model.md MetricRequest.windowStart, MetricRequest.windowEnd); the foundation schema already enforces this.
- [x] T004 Define exact-match scenario handling and validation, including explicit zero and duplicate refusal, in `apps/orchestrator/src/domain/metrics-scenario.ts` with fast tests in `apps/orchestrator/test/metrics-provider.contract.test.ts` (data-model.md MetricRequest.metric, MetricRequest.service, MetricRequest.environment, Observation.value, Observation.source, Observation.observedAt, Scenario.observation, Scenario.availableAt).

## Phase 3: US1 — Observe a named metric

**Independent test**: configure one observation, vary each identity dimension, and compare value and provenance.

- [x] T005 [US1] Add a common metrics contract fixture and tests, including the foundation kit, in `apps/orchestrator/src/testing/metrics-provider.contract.ts` (data-model.md Observation.metric, Observation.service, Observation.environment, Observation.windowStart, Observation.windowEnd).
- [x] T006 [US1] Implement the in-memory fake and run the suite in `apps/orchestrator/src/testing/metrics-provider.fake.ts` and `apps/orchestrator/test/metrics-provider.contract.test.ts`.
- [x] T007 [US1] Implement the disk-backed simulator, package entrypoint and manifest, reading scenario and simulated time from a file outside the workspace without writing, in `examples/metrics-disk/`; run the same suite on real disk and check the workspace registry is unchanged in `apps/orchestrator/test/integration/metrics-provider.contract.test.ts`.

## Phase 4: US2 — Keep uncertainty safe

**Independent test**: exercise each failure through the real host and assert hold or refusal.

- [x] T008 [US2] Add missing file, delayed, stale, future, unknown, error, timeout, malformed and mismatched response tests, using a separate fault-injecting test plugin where needed; verify no decision field or provider error text escapes and move the file clock across availability through the real host in `apps/orchestrator/test/integration/metrics-provider.contract.test.ts`.
- [x] T009 [US2] Verify foundation startup refusal and variable-isolation tests through the host in `apps/orchestrator/test/integration/capability-plugins.contract.test.ts`.
- [x] T010 [US2] Prove CI-001 by temporarily breaking the hold behavior, capture the failing test and restore it in `apps/orchestrator/test/metrics-provider.contract.test.ts`.

## Phase 5: US3 — Compare implementations

**Independent test**: generic kit and the same metrics suite pass unchanged on disk, mock and fake.

- [x] T011 [US3] Implement the network-free external-service mock and plugin entrypoint in `examples/metrics-mock/`, and exercise it with a failing network stub in `apps/orchestrator/test/integration/metrics-provider.contract.test.ts`.
- [x] T012 [US3] Run the identical generic and metrics suites on the mock and disk provider in `apps/orchestrator/test/integration/metrics-provider.contract.test.ts`, and the fake in `apps/orchestrator/test/metrics-provider.contract.test.ts`.

## Phase 6: Finish

- [x] T013 Update every outdated page, including `docs/status/build.md`; review screenshots of each changed site page using browser-pool.
- [x] T014 Run the validation in `specs/050-orchestrator-plugin-metrics/quickstart.md`, including `bun run check:fast`, `bun run check`, and `bun run test:integration`; record times and evidence.
- [x] T015 Run `/speckit.converge`, the post-converge `quatilo-review`, and open the PR against the base with the base PR link and delegated decisions in `specs/050-orchestrator-plugin-metrics/`. Done in PR #88.

## Dependencies and execution

T001–T004 precede provider implementation. US1 establishes the shared suite; US2 and US3 then use it, with separate files parallelizable after T005. Tests precede implementation. The MVP is the exact-match fake and disk provider; completion requires all three and all failure cases. Analyze is deferred until the foundation's final interfaces can be reviewed; it is the first authorized model review, not a pretext to implement early.

## Follow-ups from review

- [ ] T016 [follow-up] needs decision: share the scenario schema and matcher between fake and packaged providers, raised by claude-agent/sonnet (code review, round 1); a new shared package exceeds the review fix limit.
- [ ] T017 [follow-up] needs decision: clarify or remove the overwritten `PluginInvocation.now` in `apps/orchestrator/src/domain/capability-plugins.ts`, raised by claude-agent/sonnet (code review, round 1); it belongs to the foundation.
- [ ] T018 [follow-up] needs decision: add a fault-injection harness shared by capabilities, raised by claude-agent/sonnet (code review, round 1); it adds cross-capability scope.
