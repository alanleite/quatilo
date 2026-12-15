# Tasks: Orchestrator deploy provider

**Input**: [spec](spec.md), [plan](plan.md), [research](research.md), [data model](data-model.md), [contract](contracts/deploy.md).

Paths below are provisional until the foundation PR is rebased; preserve module boundaries if the final provider packaging differs. Write tests first and verify they fail before implementing.

## Phase 1: Setup

- [x] T001 Rebase branch onto `origin/045-orchestrator-plugins-base` at `96b49e4`; reconcile foundation contract and kit changes in `specs/047-orchestrator-plugin-deploy/`.
- [x] T002 Recheck provider installation, manifest, worker protocol and the foundation generic suite in `packages/contracts/src/testing/index.ts` and `apps/orchestrator/src/adapters/capability-plugins.ts`; record any incompatibility before implementation.

## Phase 2: Foundation

- [x] T003 Define provider test factory and shared behavioral suite in `packages/deploy-plugin/src/testing/deploy-store.contract.ts`, invoking the foundation generic conformance kit.
- [x] T004 Add fast tests for pure action identity, target isolation and explicit rollback in `packages/deploy-plugin/test/deploy.test.ts` and its contract suite.
- [x] T005 Implement pure simulated action transitions in `packages/deploy-plugin/src/domain/deploy.ts`, including `data-model.md Action.operationId` uniqueness and conflicting reuse.

## Phase 3: User Story 1 — deploy and roll back

**Independent test**: Deploy and roll back explicit versions, then observe the matching action and target.

- [x] T006 [US1] Add deploy, rollback and exact target observation cases to `packages/deploy-plugin/src/testing/deploy-store.contract.ts`.
- [x] T007 [US1] Implement the in-memory fake and fast suite in `packages/deploy-plugin/src/testing/deploy-store.fake.ts` and `packages/deploy-plugin/test/deploy-store.contract.test.ts`.
- [x] T008 [US1] Implement provider composition/entry for the base worker in `packages/deploy-plugin/src/main.ts` and `packages/deploy-mock/src/main.ts`, without direct Orchestrator domain-to-provider imports.

## Phase 4: User Story 2 — reconcile uncertain effects

**Independent test**: Lose an effect response, observe its original identifier, and verify uncertainty never authorizes blind retry.

- [x] T009 [US2] Add lost response, unknown identifier, duplicate and conflicting identifier cases in `packages/deploy-plugin/src/testing/deploy-store.contract.ts`; assert conflict does not change state and the dispatched host call holds conservatively in `apps/orchestrator/test/integration/deploy-provider.test.ts`.
- [x] T010 [US2] Test host error, timeout, absent, stale, future, unknown, mismatched and malformed results in `apps/orchestrator/test/deploy-plugin-safety.test.ts` and `apps/orchestrator/test/integration/capability-plugins.contract.test.ts` and `deploy-provider.test.ts`; assert safe hold/refusal and effect uncertainty.
- [x] T011 [US2] Verify missing package and wrong contract version refuse startup in `apps/orchestrator/test/integration/deploy-provider.test.ts`.
- [x] T012 [US2] Complete reconciliation and conflict refusal with no duplicate effect in `packages/deploy-plugin/src/domain/deploy.ts` and `packages/deploy-plugin/src/testing/deploy-store.fake.ts`.
- [x] T013 [US2] Prove CI-001 by breaking safe interpretation, observing the targeted test fail, restoring behavior and recording outputs in `specs/047-orchestrator-plugin-deploy/quickstart.md`.
- [x] T014 [US2] Prove CI-002 by breaking deduplication and target matching, observing the targeted contract tests fail, restoring behavior and recording outputs in `specs/047-orchestrator-plugin-deploy/quickstart.md`.

## Phase 5: User Story 3 — interchangeable providers

**Independent test**: Run one suite on fake, mock and disk, reopen disk state and simulate storage failures.

- [x] T015 [US3] Add disk-only persistence, corrupt/unavailable state, stale lock and concurrent write cases in `packages/deploy-plugin/test/integration/deploy-store.contract.test.ts`; retain the same behavioral suite for all three providers.
- [x] T016 [US3] Implement the independent simulated external service in `packages/deploy-mock/src/adapters/mock-service.ts` and run the shared suite in `packages/deploy-mock/test/integration/deploy-mock.contract.test.ts`, never importing `src/testing/` into the composition entry.
- [x] T017 [US3] Implement the disk-backed simulation with safe serialization/refusal and atomic state replacement in `packages/deploy-plugin/src/adapters/deploy-store.ts`; run the shared suite against disk in `packages/deploy-plugin/test/integration/deploy-store.contract.test.ts`.
- [x] T018 [US3] Wire installable packages, declared storage location and a system clock in `packages/deploy-plugin/src/main.ts` and `packages/deploy-mock/src/main.ts`; inject a deterministic clock in direct tests and validate workspace installation through `apps/orchestrator/test/integration/deploy-provider.test.ts`.

## Phase 6: Cross-cutting and delivery

- [x] T019 Update all affected English site pages, including `docs/architecture/orchestrator.md` and `docs/status/build.md`, and `specs/047-orchestrator-plugin-deploy/quickstart.md` with verified commands and limits.
- [x] T020 Capture and review every changed docs page through the browser-pool skill; record screenshot paths in `specs/047-orchestrator-plugin-deploy/quickstart.md`.
- [x] T021 Run `bun run check:fast`, `bun run check` and `bun run test:integration`, record timings and outputs in `specs/047-orchestrator-plugin-deploy/quickstart.md`; preserve budgets.
- [x] T022 Run `/speckit.analyze` and post-`/speckit.converge` review at their prescribed points with `quatilo-review`; record authorized model reviews and resolutions in `specs/047-orchestrator-plugin-deploy/analysis.md`.
- [x] T023 Open an unmerged PR based on `045-orchestrator-plugins-base`, link the base PR, include proposed decisions, review results, screenshots, test evidence and remaining limits in its body.

## Dependencies and execution

T001–T005 precede all stories. US1 establishes the common operation; US2 and US3 extend it and can develop separately after that baseline, but share the contract suite and must coordinate edits. T019–T023 follow all stories. The analyze review belongs after tasks and before implementation; perform it after rebasing and reconciling T001–T002, not against a moving foundation. The second review follows converge. No capability PR besides the base is a dependency.

MVP is US1 on the fake; delivery requires all three stories and checks. Parallel opportunity: host failure tests T010–T011 can be prepared independently of mock T016 after the shared suite stabilizes.

## Follow-ups from review

- [ ] T024 [follow-up] needs decision: add a separate mutation proof for the independent mock's identity rules at `packages/deploy-mock/src/adapters/mock-service.ts`, raised by claude-agent/sonnet (code review, round 2); the existing invariant mutation proof covers the disk provider and this adds a new proof mechanism outside the requested review fix.
