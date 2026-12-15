# Tasks: Required pull request reviews

## Setup

- [x] T001 Record approved scope, constitution amendment, research and contracts in `specs/026-required-reviews/`.
- [x] T002 Run artifact review before implementation per `.opencode/skills/quatilo-review/SKILL.md`.

## User Story 1: Review a critical change

Independent test: required review pauses a persisted merge deadline and is visible with the PR link, then approval permits automatic merge.

- [x] T003 [US1] Write failing review and timeout tests in `apps/orchestrator/test/domain/merge.test.ts`, then cover known failures during review, overlapping multi-PR review waits and required → unknown → approved; verify changed heads and persisted state in adapter contracts.
- [x] T004 [US1] Add review observations to `apps/orchestrator/src/domain/merge.ts`, the CodeHost fake and shared contract suite; add stand-in tests in `apps/orchestrator/test/integration/`.
- [x] T005 [US1] Implement isolated GraphQL review reads in `apps/orchestrator/src/adapters/github-code-host.ts` without changing authentication; reject malformed, failed or mismatched-head responses.
- [x] T006 [US1] Persist paused time and emit wait transitions in `apps/orchestrator/src/domain/merge.ts`, `run.ts` and `decisions.ts`; expose and validate facts in `packages/contracts/`, run `bun run contracts:export` and include generated schemas.
- [x] T007 [US1] Resolve the Runner PR-ready fact's flow run to its artifact and project it with review-wait facts in `apps/studio/src/app/project-fact.ts` and `apps/studio/src/domain/artifact-events.ts`, with API and projection tests.
- [x] T008 [US1] Show the pull request and current review wait in `apps/studio-web/src/`, clearing it on step/run end and rejecting unsafe URLs, with tests; avoid overlapping app files with 025.

## User Story 2: Preserve ordinary merge behavior

Independent test: a PR without review merges as before, and a non-review blocker retains its remaining timeout.

- [x] T009 [US2] Test no-review, approved, other-blocked, unreachable, changed head between observation and merge, and resumed-budget cases in `apps/orchestrator/test/`.
- [x] T010 [US2] Ensure the existing merge safety and timeout behavior in `apps/orchestrator/src/domain/merge.ts` satisfies these tests.

## Verification and documentation

- [x] T011 Update `docs/product/why.md`, `docs/product/guarantees.md`, other affected product pages, `docs/architecture/decisions.md`, `docs/architecture/orchestrator.md`, status and affected existing contracts in `docs/` and `specs/`.
- [x] T012 Prove CI-001 and CI-002 by breaking each guard, recording the failed test, and restoring it.
- [x] T013 Run relevant domain and integration tests and `bun run check` with the specified credentials and fallback model.
- [x] T014 Review screenshots of the changed site pages and Studio app using the browser pool, keeping the artifacts outside the repository.
- [x] T015 Run `/speckit.converge`, then the configured code-review round and open a PR without merging; list the constitution amendment and any pending evidence. Done in PR #55.

## Deferred proof

Once the rule and App exist, verify review states with a read-only GitHub call and report the eligible-reviewer constraint.

## Dependencies

T002 precedes implementation. T003 precedes T004–T006; T006 precedes T007–T008; T010 follows T006. T011–T014 follow implementation; T015 follows convergence and the full check. The deferred proof awaits external setup and may follow PR creation. Spec 025 also edits several product and status docs; synchronize them after it lands.
