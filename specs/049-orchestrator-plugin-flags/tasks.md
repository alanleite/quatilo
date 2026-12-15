# Tasks: Orchestrator feature flags

**Input**: [spec](spec.md), [plan](plan.md), [research](research.md), [data model](data-model.md) and [contract](contracts/flags.md).

## Phase 1: Foundation

- [x] T001 Rebase this branch on `origin/045-orchestrator-plugins-base` and compare `specs/045-orchestrator-plugins-base/contracts/capabilities.md` and `packages/contracts/src/domain/capabilities.ts` with this design.
- [x] T002 Update `specs/049-orchestrator-plugin-flags/plan.md` and `specs/049-orchestrator-plugin-flags/contracts/flags.md` for any final base changes without depending on another capability.
- [x] T003 Run `/speckit.analyze` and the authorized `quatilo-review` review at that point before implementation; record findings in `specs/049-orchestrator-plugin-flags/analysis.md`.

## Phase 2: User Story 1 — Change and observe exposure (P1)

**Independent test**: Invoke each provider with the same suite to set and observe flags across independent names and environments.

- [x] T004 [US1] Write the shared flag suite in `packages/contracts/src/testing/flags.contract.ts`, invoking the generic base kit and covering `data-model.md Flag.flag`, `Flag.environment`, `Flag.percentage`, `Flag.currentOperationId` and `Operation.observedAt`.
- [x] T005 [US1] Export the suite from `packages/contracts/src/testing/index.ts` without exposing it in the runtime entry.
- [x] T006 [US1] Implement the in-memory provider fake in `packages/orchestrator-plugin-flags/src/testing/index.ts` and run the suite in `packages/orchestrator-plugin-flags/test/flags.contract.test.ts`.
- [x] T007 [US1] Implement the disk simulator in `packages/orchestrator-plugin-flags/src/adapters/flags-disk.ts` and its standalone plugin entry in `packages/orchestrator-plugin-flags/src/main.ts`; run the same suite against real disk in `packages/orchestrator-plugin-flags/test/integration/flags-disk.contract.test.ts`.
- [x] T008 [US1] Implement the offline service mock with independent stateful service behavior in `packages/orchestrator-plugin-flags-mock/src/domain/` and `packages/orchestrator-plugin-flags-mock/src/adapters/`, compose in `packages/orchestrator-plugin-flags-mock/src/main.ts`, and run the same suite in `packages/orchestrator-plugin-flags-mock/test/integration/flags-mock.contract.test.ts`.
- [x] T009 [US1] Install each declared provider in a disposable workspace and exercise it via the actual base host and separate process in `apps/orchestrator/test/integration/flags-plugins.test.ts`, including fractional percentages and persistence across invocations.

## Phase 3: User Story 2 — Keep uncertain changes safe (P1)

**Independent test**: Inject failure and uncertain observations through the host and prove no case reports success or repeats an uncertain effect.

- [x] T010 [US2] Add shared scenarios for `data-model.md Operation.operationId`, immutable `Operation.flag`, `Operation.environment`, `Operation.percentage`, identical replay including after supersession, conflicting reuse, never-set flag, wrong target, unknown and superseded operations to `packages/contracts/src/testing/flags.contract.ts`.
- [x] T011 [US2] Implement safe reconciliation and replay in `packages/orchestrator-plugin-flags/src/domain/`, used by its fake and disk adapter, and the independently implemented mock domain in `packages/orchestrator-plugin-flags-mock/src/domain/`, with `data-model.md Operation` atomic transition and fail-closed invalid storage.
- [x] T012 [US2] Test concurrent writers, lock contention, interrupted write including a leftover lock holding until safely cleared, corrupt storage and restart in `packages/orchestrator-plugin-flags/test/integration/flags-disk.contract.test.ts` and `packages/orchestrator-plugin-flags-mock/test/integration/flags-mock.contract.test.ts`.
- [x] T013 [US2] Use test-only misbehaving plugins to test error, timeout, absent, late, future, unknown, malformed, wrong-target, wrong-percentage and extra rollout-directive responses through the host in `apps/orchestrator/test/integration/flags-plugins.test.ts`; assert hold or refuse and effect uncertainty. Cover missing package and version using the foundation's startup tests.
- [x] T014 [US2] Test that reconciliation compares observation against the original requested percentage in `packages/contracts/src/testing/flags.contract.ts`; do not introduce an unused Orchestrator decision before the launch loop.
- [x] T015 [US2] Prove CI-001 and CI-002 with deterministic temporary mutations in `scripts/prove-flags-invariants.ts`; baseline passes, each mutation fails, originals stay intact.

## Phase 4: Cross-cutting

- [x] T016 Update every outdated page, including definitions of exposure, flag operation and observation in `docs/architecture/orchestrator.md` and delivery status in `docs/status/build.md`, in English; keep final design separate from implementation progress.
- [x] T017 Review screenshots of every changed site page through browser-pool and record paths and observations in `specs/049-orchestrator-plugin-flags/quickstart.md`.
- [x] T018 Run `bun run check:fast`, `bun run check`, `bun run test:integration` and `bun scripts/prove-flags-invariants.ts`; record summaries, time budgets and limitations in `specs/049-orchestrator-plugin-flags/quickstart.md`.
- [x] T019 Run `/speckit.converge`, then the authorized post-converge `quatilo-review` round, resolve permitted findings and record evidence in `specs/049-orchestrator-plugin-flags/analysis.md`.
- [x] T020 Open the PR against `045-orchestrator-plugins-base`, link the base PR, include delegated decisions as proposals and paste the check results; do not merge. Done in PR #89.

## Dependencies and strategy

T001–T003 precede implementation. T004–T009 establish the set/observe MVP. T010–T015 extend it with failure handling and reconciliation; within each task write and run the failing test before implementing its behavior. T016–T020 complete the delivery and reviews. Providers can be implemented separately after the shared suite is fixed, but their tests must exercise the identical suite; nothing depends on the other four capabilities.

The package names above are proposed paths; reconcile them with the final foundation's package layout in T002. No second person or agent is needed for the work itself; model review follows project rules only at its two prescribed points.

## Follow-ups from review

- [ ] T021 [follow-up] needs decision: define retention for operation identifiers if simulated state is ever pruned, raised by claude-agent/sonnet (artifact review, round 1); pruning is outside this spec.
- [ ] T022 [follow-up] needs decision: add a tool for clearing a lock after a crash, raised by claude-agent/sonnet (artifact review, round 1); operator tooling is outside this spec.
- [ ] T023 [follow-up] needs decision: run the invariant proof automatically in every check, raised by claude-agent/sonnet (artifact review, round 1); changing check orchestration is outside this spec.
- [ ] T024 [follow-up] needs decision: add fsync-based durability for simulated state, raised by claude-agent/sonnet (code review, round 1); production durability is outside the simulated capability.
- [ ] T025 [follow-up] needs decision: add retry or backoff on lock contention, raised by claude-agent/sonnet (code review, round 1); the existing contract safely holds on contention.
- [ ] T026 [follow-up] needs decision: detect loss of an initialized flag state file instead of treating it as a new store, found by openai/gpt-6.1-terra (code review, round 1); distinguishing loss from first initialization requires a new marker or explicit initialization outside the review fix limit.
