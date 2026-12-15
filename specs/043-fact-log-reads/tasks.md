# Tasks: Fact Log Reads

**Input**: [spec](spec.md), [plan](plan.md), [research](research.md),
[data model](data-model.md) and [contract](contracts/fact-reads.md).

## Foundation

- [x] T001 Extend the `FactStore` contract tests in `packages/fact-log/src/testing/fact-store.contract.ts` for filters, order, read-your-writes, rollback, initial positions and concurrent initialization.
- [x] T002 Add the operations in `packages/fact-log/src/ports.ts`, `packages/fact-log/src/testing/fact-store.fake.ts` and `packages/fact-log/src/adapters/postgres-store.ts`; run the suite on fake and PostgreSQL.

## User Story 1: Safe fact reads

**Independent test**: A known valid history keeps its projection; invalid or
unknown-version history stops and reports without committing effects.

- [x] T003 [US1] Add tests of valid, invalid and unknown-version artifact histories, rollback, trigger position, restart, non-payload reporting, watcher refusal before code-host action and serve exit in `apps/orchestrator/src/testing/facts.contract.ts` and `apps/orchestrator/test/`; prove supported-version conversion using a contract test registry when needed.
- [x] T004 [US1] Add contract validation, conversion and refusal values for artifact history in `packages/fact-log/src/app/` and `packages/fact-log/src/domain/`.
- [x] T005 [US1] Propagate refusals through `apps/orchestrator/src/ports.ts`, `src/app/`, `src/adapters/log-facts.ts`, `src/testing/facts.fake.ts` and `src/main.ts`, including merge watcher refusal before code-host action and serve exit.
- [x] T006 [US1] Compare the valid projection with the pre-change expectations in the existing Facts contract suites and run both suites.

## User Story 2: One boundary for facts

**Independent test**: Inject external fact-table SQL into a workspace tree and
see the architecture check fail while the documented dashboard remains allowed.

- [x] T007 [US2] Replace the Studio and Orchestrator SQL with package operations in `apps/studio/src/adapters/log-facts.ts` and `apps/orchestrator/src/adapters/log-facts.ts`.
- [x] T008 [US2] Add the table-ownership check and negative tests in `scripts/check-architecture.ts` and `scripts/check-architecture.test.ts`; retain the documented dashboard exception.
- [x] T009 [US2] Move external integration-test table access behind the owning package without weakening the boundary or dropping privilege coverage.
- [x] T010 [US2] Compare the Studio projection against the pre-change expectations in the existing Facts contract suites and run both suites.

## Verification

- [x] T011 Update `packages/fact-log/AGENTS.md`, `docs/status/build.md` and any docs left outdated; record the approved invalid-fact decision in `docs/architecture/communication.md`.
- [x] T012 Prove CI-001 and CI-002 by breaking each behavior and recording the test failures before restoring it.
- [x] T013 Run `bun run check`, `bun run test:integration` and the post-converge code review; record outputs.
- [x] T014 Review screenshots of each changed site page; commit in the worktree and open the PR after Alan's approval.

## Dependencies

T001 precedes T002; T002 precedes T004 and T007. T003 precedes T004 and T005.
T008 and T009 may proceed independently of T003–T007; T009 follows T008. Verification follows both
stories. The artifact review runs before implementation; code review runs after
convergence and the synthetic check.

The 42 production event types currently have no older supported version.
`packages/contracts/test/conversion.test.ts` exercises conversion with its
multi-version test registry; `readFacts` calls the same public `readEvent`.
The invalid-history integration test exercises both payload and version
refusals through the actual Orchestrator process.
