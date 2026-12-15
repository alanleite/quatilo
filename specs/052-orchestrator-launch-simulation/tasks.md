# Tasks: simulated launch

**Input**: `specs/052-orchestrator-launch-simulation/spec.md`, `plan.md`, `research.md`, `data-model.md` and `contracts/launch.md`.

Tests precede each behavior. Synthetic tests use fakes; adapter integration uses disposable PostgreSQL and local plugins. No test contacts a real vendor or uses credentials.

## Phase 1: Dependency integration

- [x] T001 After the lead signals all five PRs are open, record their links and exact heads plus PR #85 in `specs/052-orchestrator-launch-simulation/research.md`. Done: recorded in `research.md`.
- [x] T002 Create and push an integration branch based on PR #85 with the five capability branches merged; merge it into `052-orchestrator-launch-simulation` and resolve actual conflicts without merging any PR, as `specs/052-orchestrator-launch-simulation/plan.md` specifies. Done: the integration branch was PR #91's base.
- [ ] T003 Reconcile the final five provider APIs and update `specs/052-orchestrator-launch-simulation/contracts/launch.md` and `plan.md` before implementing.

## Phase 2: Shared foundation

- [x] T026 Run `/speckit.analyze` and its authorized artifact review before implementation, including any required remediation and follow-up round. Done: recorded in `analysis.md`.
- [x] T004 Define and test strict versioned launch fact schemas and exports in `packages/contracts/src/domain/types/` and `packages/contracts/src/domain/production.ts`; generate `packages/contracts/schemas/` with `bun run contracts:export`. Done in PR #91.
- [x] T005 Define launch state, approved policy snapshot, logical-action key, operation identity and pure event reduction in `apps/orchestrator/src/domain/launch.ts`; add deterministic tests in `apps/orchestrator/test/launch.test.ts`. Done in PR #91.
- [x] T006 Add transactional launch state and complete fact-history access to existing ports in `apps/orchestrator/src/ports.ts` only where needed; update adapters, fakes and shared contract suites in `apps/orchestrator/src/adapters/` and `apps/orchestrator/src/testing/`, with both fast and integration contract tests. Done in PR #91.
- [x] T007 Test duplicate facts, concurrent controllers, uncertain database commit and interruptions before and after intent commit, provider dispatch and result recording in `apps/orchestrator/test/` and `apps/orchestrator/test/integration/`. Done in PR #91.
- [x] T008 Implement the effect coordinator in `apps/orchestrator/src/app/launch.ts`: lock and persist decision plus action intent, invoke only through capability ports outside the transaction, then persist result or uncertainty; recover pending actions by observation or person hold, never blind resend. Done in PR #91.

## Phase 3: User Story 1 — healthy launch

**Independent test**: Fresh healthy observations reach each configured exposure stage and 100%; replay produces the same decisions without invoking providers.

- [ ] T009 [US1] Write fast tests for approved-policy admission, declared irreversible effects and responsible person, approval verification before dispatch, configurable stages, optional experiment and deterministic healthy progression in `apps/orchestrator/test/launch.test.ts`.
- [x] T010 [US1] Implement the pure healthy decisions in `apps/orchestrator/src/domain/launch.ts` and perform effects through the existing capability port in `apps/orchestrator/src/app/launch.ts`. Done in PR #91.
- [x] T011 [US1] Test a healthy launch with all five local simulated capabilities and persisted, ordered facts in `apps/orchestrator/test/integration/launch-scenarios.test.ts`; replay those facts with providers that fail if invoked. Done in PR #91.

## Phase 4: User Story 2 — threshold breach

**Independent test**: A threshold breach records the decision, alert, flag disable and rollback; a failed alert does not block the other safety actions.

- [x] T012 [US2] Test threshold breach, alert failure and uncertainty, independently attempted safety actions and unconfirmed safety outcomes in `apps/orchestrator/test/launch.test.ts` and `apps/orchestrator/test/launch-app.test.ts`. Done in PR #91.
- [x] T013 [US2] Implement breach decisions and non-blocking independent safety effects in `apps/orchestrator/src/domain/launch.ts` and `apps/orchestrator/src/app/launch.ts`. Done in PR #91.
- [x] T014 [US2] Exercise and list the breach scenario's actual persisted facts and replay in `apps/orchestrator/test/integration/launch-scenarios.test.ts`. Done in PR #91.

## Phase 5: User Story 3 — hold and request a person

**Independent test**: An absent metric holds without further exposure and records a person request separately from alert delivery.

- [ ] T015 [US3] Test absent, stale, future, unknown and malformed observations, provider error/timeout, missing/incompatible provider and unconfirmed actions in `apps/orchestrator/test/launch.test.ts` and `apps/orchestrator/test/launch-app.test.ts`.
- [x] T016 [US3] Implement hold and separate person-request facts without claiming alert delivery in `apps/orchestrator/src/domain/launch.ts` and `apps/orchestrator/src/app/launch.ts`. Done in PR #91.
- [x] T017 [US3] Exercise and list the missing-metric scenario's actual persisted facts and replay in `apps/orchestrator/test/integration/launch-scenarios.test.ts`. Done in PR #91.

## Phase 6: User Story 4 — local exploration

**Independent test**: One documented command runs all three scenarios and prints their ordered persisted facts, outcomes and replay comparison.

- [ ] T018 [US4] Define deterministic local scenario data and workspace/plugin declarations in `examples/launch-simulation/`, using the final five simulated provider interfaces.
- [x] T019 [US4] Implement a Bun command in `scripts/` and expose it through `package.json`; use its own disposable PostgreSQL and temporary provider state, never a shared database, credentials or vendor network. Done in PR #91: `bun run launch:simulation`.
- [ ] T020 [US4] Test the command's three traces, failure exit, cleanup and replay output in `apps/orchestrator/test/integration/launch-scenarios.test.ts`; document the exact command and prerequisites in `specs/052-orchestrator-launch-simulation/quickstart.md` and the appropriate docs page.

## Phase 7: Verification and delivery

- [x] T021 Prove CI-001 and CI-002 by breaking each behavior, demonstrating respectively the unknown-signal test in T015 and restart test in T007 fail, restoring them and recording failing and passing commands and output in `specs/052-orchestrator-launch-simulation/quickstart.md`. Done: recorded in `quickstart.md`.
- [x] T022 Update outdated Product, Architecture and Status pages, contracts and affected agent guidance in English; capture and review screenshots of every changed site page. Done in PR #91.
- [x] T023 Run `/speckit.converge` and the required code review after convergence; record findings and follow-ups. Done: recorded in `code-review.md`.
- [x] T024 Run and record `bun run check:fast`, `bun run check`, `bun run test:integration` and the local scenario command, respecting the specified budgets. Done in PR #91.
- [x] T025 Commit, push and open the launch PR against the integration branch with PR #85 and all five capability PRs linked, exact heads and actual scenario fact sequences; do not merge. Done in PR #91.

## Dependencies and strategy

T026 precedes implementation. T001–T003 reconcile dependencies as they become available; remaining capability interfaces must be reconciled before their integration. T004–T008 establish the shared facts, state and effect boundary. US1, US2 and US3 then test independent decision cases over that foundation; US4 composes them. T021–T025 complete evidence and delivery. The five capability implementations remain independently reviewable: the integration branch is only this PR's review base.

## Phase 8: Convergence

- [x] T027 Test and correct interrupted commits and provider calls at each boundary, including uncertain commits and concurrent controllers on one launch, per plan: effect coordination and T007 (partial).

## Follow-ups from review

- [x] T028 Serialize deciding and recording intent with the Orchestrator's launch-specific transaction lock; after commit check the latest intent and recorded holds before ordinary dispatch. A later hold may race dispatch, as accepted by the lead.
- [x] T029 Preserve every stage observation and prioritize any recorded breach over stale or newer healthy evidence.
- [x] T030 Reject a metric window starting before the stage's confirmed exposure.
- [x] T031 Bind alert operation identity to launch, breach reason, alert ID and message digest.
- [ ] T032 [follow-up] needs decision: establish complete durable experiment history across launches before configuration at `apps/orchestrator/src/app/launch-run.ts:34`, raised by openai/gpt-6.1-terra (code review, round 2); the existing input is supplied by the caller and a shared cross-launch history requires a new coordination mechanism.
- [x] T033 Test two controllers and exclusive lock ownership against PostgreSQL.
- [x] T034 Verify the exact ordered fact-type sequences for all three integration scenarios.
- [ ] T035 [follow-up] needs decision: add a clock-driven wait until the exposure window and tolerance elapse at `apps/orchestrator/src/app/launch-run.ts`; currently an incomplete window holds early and requests a person. A wait outcome, its durable scheduling and replay contract require extending the existing design.
- [x] T036 Keep protective dispatch independent of subsequent holds or intents; prevent advancement after a hold or newer intent. Test both and prove the tests with mutations.
