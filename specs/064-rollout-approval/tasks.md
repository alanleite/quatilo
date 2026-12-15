# Tasks: Approved rollout before merge

**Input**: [spec](spec.md), [plan](plan.md), [research](research.md), [data model](data-model.md), [contract](contracts/rollout.md)

Tests precede the behavior they cover. Each changed port keeps its adapter, fake, shared contract suite and fast and integration contract tests. Do not run a real provider, model, GitHub, Quatilo Prod or a pilot company's installation.

## Phase 1: Setup

- [x] T001 Verify the worktree, existing ignore rules and baseline configuration in `.gitignore`, `package.json` and `specs/064-rollout-approval/plan.md` without changing unrelated work.

## Phase 2: Shared contracts

- [x] T002 Write failing strict document tests in `packages/contracts/test/rollout.test.ts` for every constraint of Rollout definition in `specs/064-rollout-approval/data-model.md`, including malformed JSON, duplicate metrics and rules, invalid split, zero and empty effects.
- [x] T003 Implement and export the pure v1 document schema and validation in `packages/contracts/src/domain/rollout.ts` and `packages/contracts/src/index.ts`: `data-model.md Rollout.version`, `Rollout.area`, `Rollout.service`, `Rollout.environment`, `Rollout.flag`, `Rollout.experiment`, `Rollout.productMetric`, `Rollout.protectionMetrics`, `Metric.name`, `Metric.minimumSample`, `Metric.anomalyRules`, `Protection.worseWhen`, `Protection.absoluteLimit`, `Rollout.minimumWindowDays`, `Rollout.checkEveryHours`, `Rollout.decisionCriteria` and `Rollout.irreversibleEffects`, per `specs/064-rollout-approval/contracts/rollout.md`.
- [x] T004 Add compatible selected-step, pending and admission-intent fact contracts in `packages/contracts/src/domain/types/studio-facts.ts`, `packages/contracts/src/domain/types/orchestrator-facts.ts` and `packages/contracts/test/`; preserve reads of old facts and run `bun run contracts:export`. The checked merge intent lives in the execution run.

## Phase 3: User Story 1 — Approve the exact pair (P1)

**Goal**: A person can inspect and approve the selected version's exact spec and rollout files; older flows work unchanged.

**Independent test**: Drive Studio approval and revision with fake content, then display each version through the public API and Studio Web; invalid or unavailable bytes refuse approval.

- [x] T005 [US1] Add failing flow parser, snapshot and approval tests in `apps/studio/test/domain/catalog-flow.test.ts` and `apps/studio/test/app/steps.test.ts` for the optional selected-step marker, legacy flows, missing/mismatched files, malformed content, stale versions and revision.
- [x] T006 [US1] Implement the selected step and immutable marker in `apps/studio/src/domain/flow.ts`, `apps/studio/src/domain/facts.ts` and `apps/studio/src/domain/decisions.ts`, retaining compatibility with old snapshots and facts.
- [x] T007 [US1] Validate both exact files when a selected round with no editable questions is recorded and again on every approval, using verified ContentStore reads and a locked current version, in `apps/studio/src/app/handle-fact.ts`, `apps/studio/src/app/operations.ts` and `apps/studio/src/domain/`; allow an incomplete version with editable questions to reach people for revision, preserve safe refusals.
- [x] T008 [US1] Add failing Studio API port contract and HTTP adapter tests for authenticated version-file reads and failure/path handling in `apps/studio-web/src/testing/studio-api.contract.ts`, `apps/studio-web/test/studio-api.contract.test.ts` and `apps/studio-web/test/integration/http-contract.test.ts`.
- [x] T009 [US1] Extend the `StudioApi` port, fake and HTTP adapter for version-file reads in `apps/studio-web/src/ports.ts`, `apps/studio-web/src/testing/studio-api.fake.ts` and `apps/studio-web/src/adapters/http-studio-api.ts`, keeping hashes and tokens out of URLs and responses.
- [x] T010 [US1] Add failing current and historical version screen tests for safe, exact-version content, loading, failures and stale-load replacement in `apps/studio-web/test/integration/page.test.tsx`; implement the viewer in `apps/studio-web/src/adapters/page/screens/Step.tsx` and `apps/studio-web/src/adapters/page/screens/Version.tsx`.
- [x] T011 [US1] First add failing tests to `apps/studio/test/example-workspace.test.ts`, then configure the example selected flow and execution, generating and revising the paired files without invented inputs, in `examples/workspace/flows/change.yaml`, `examples/workspace/executions/implement.yaml`, `examples/workspace/.opencode/skills/write-spec/SKILL.md`, `examples/workspace/.opencode/skills/revise-spec/SKILL.md` and their consumers.

## Phase 4: User Story 2 — Gate every merge (P1)

**Goal**: Only a fresh, matching, approved and resource-verified merge may produce an admission intent; external merges without evidence stay pending and visible.

**Independent test**: Run the merge watcher with simulated provider replies, controlled code-host state and persisted runs. Verify effects, prior evidence, retries and visible pending without launching.

- [x] T012 [US2] Write failing execution opt-in, approved identity and dispatch tests in `apps/orchestrator/test/domain/approval.test.ts`, `apps/orchestrator/test/domain/workspace.test.ts` and `apps/orchestrator/test/app/` for Approved identity in `specs/064-rollout-approval/data-model.md`, including both hashes, ambiguous matches, old facts and changed approvals.
- [x] T013 [US2] Implement selection and frozen identity checks at first and subsequent dispatch in `apps/orchestrator/src/domain/workspace.ts`, `apps/orchestrator/src/domain/approval.ts`, `apps/orchestrator/src/domain/run.ts`, `apps/orchestrator/src/domain/decisions.ts` and `apps/orchestrator/src/app/context.ts`; extend the real and fake store contract for legacy records and restart in `apps/orchestrator/src/adapters/postgres-orchestrator-store.ts` and `apps/orchestrator/src/testing/orchestrator-store.contract.ts`.
- [x] T014 [US2] Write the failing plugin generation and freshness contract suite for Existence observation in `specs/064-rollout-approval/data-model.md` in `apps/orchestrator/src/testing/capability-plugins.contract.ts`, `apps/orchestrator/test/capability-plugins.contract.test.ts` and `apps/orchestrator/test/integration/capability-plugins.contract.test.ts`, including configuration change during a call and after restart.
- [x] T015 [US2] Extend the capability port, fake and subprocess adapter with a non-secret configuration generation and fail-closed change detection in `apps/orchestrator/src/ports.ts`, `apps/orchestrator/src/testing/capability-plugins.fake.ts`, `apps/orchestrator/src/adapters/capability-plugins.ts` and `apps/orchestrator/src/main.ts`.
- [x] T016 [US2] Add failing discovery contract tests for PRs already merged before the first watcher pass, ambiguity and legacy behavior in `apps/orchestrator/src/testing/code-host.contract.ts` and `apps/orchestrator/test/integration/code-host.contract.test.ts`; implement the smallest reliable discovery in `apps/orchestrator/src/ports.ts`, `apps/orchestrator/src/testing/code-host.fake.ts` and `apps/orchestrator/src/adapters/github-code-host.ts`.
- [x] T017 [US2] Add failing merge watcher and decision tests in `apps/orchestrator/test/app/merge.test.ts`, `apps/orchestrator/test/app/rollout-races.test.ts` and `apps/orchestrator/test/domain/merge.test.ts` for each flag and metric, `absent`, unknown, timeout, invalid identity, stale or future observations, missing configuration, per-PR rechecks, changed revision or approval, partial merges, lost answers and restart, including safe visible reasons for provider failures and reconciliation of a checked intent after restart.
- [x] T018 [US2] Implement pre-merge observation, 60-second revalidation, frozen identity comparison and persisted checked intent in `apps/orchestrator/src/app/watch-merges.ts`, `apps/orchestrator/src/domain/merge.ts`, `apps/orchestrator/src/domain/run.ts` and `apps/orchestrator/src/adapters/postgres-orchestrator-store.ts`; preserve the host's expected-head check and reconcile unknown answers before retry.
- [x] T019 [US2] Test role-visible rollout holds through `apps/studio/test/domain/artifact-events.test.ts`, `apps/studio/test/app/artifact-list.test.ts` and `apps/studio-web/test/domain/executions.test.ts`. The Orchestrator emits rollout-specific wait events and Studio projects them into the pending artifact view and filters shared with Resolvido. Prove the pending request survives polls and restart, exposes no secret, requires no external notification, stops further merges after an external merge and never creates admission.
- [x] T020 [US2] First add failing atomicity and idempotency tests in `apps/orchestrator/src/testing/orchestrator-store.contract.ts` and `apps/orchestrator/test/app/merge.test.ts`; then implement the admission intent after all checked merges in `apps/orchestrator/src/domain/decisions.ts` and `apps/orchestrator/src/domain/merge.ts`; no launch or provider effect starts.
- [x] T021 [US2] Add local stand-in end-to-end coverage of approved inputs, simulated provider checks, merge, admission intent and external pending in `apps/orchestrator/test/integration/orchestrator.e2e.test.ts`, with no live model, vendor or code host.

## Phase 5: Verification and delivery

- [x] T022 Update all affected workspace, facts, API and web contracts in `specs/007-studio/contracts/`, `specs/008-studio-web/contracts/`, `specs/016-orchestrator/contracts/` and `specs/064-rollout-approval/contracts/`.
- [x] T023 Update every outdated subject page and agent instruction and review screenshots of each changed site page and Studio Web screen through the disposable browser pool. Verify the shared pending-request text in `docs/product/guarantees.md` already delivered by Resolvido.
- [x] T024 Prove CI-001 and CI-002 by separately breaking the matching guards, running the focused tests to observe failure, restoring the guards and recording both results in `specs/064-rollout-approval/`.
- [x] T025 Run focused synthetic and integration tests, `bun run contracts:check`, `bun run check:fast` and `bun run check`; record results, timings, screenshots and simulation limits in `specs/064-rollout-approval/`. The merge queue owns the full integration suite on the rebased head, under `/private/tmp/quatilo-integration.lock`.
- [x] T026 Complete `/speckit.converge` and the required two-model code review, fix in-scope findings under the project rules, then open an unmerged PR against `main` now that the base PR has merged, with checks, references and follow-ups.

## Follow-ups from review

- [ ] T027 [follow-up] needs decision: consider positive minimum sample and a check interval not exceeding the observation window in `specs/064-rollout-approval/contracts/rollout.md`, raised by `claude-agent/sonnet` (artifact review, round 1); these add constraints not decided in the approved design.
- [ ] T028 [follow-up] needs decision: consider explicit byte and text limits for rollout files in `specs/064-rollout-approval/contracts/rollout.md`, raised by `claude-agent/sonnet` (artifact review, round 1); a new resource limit is beyond the approved contract.
- [ ] T029 [follow-up] needs decision: clarify the constitution's universal metrics guarantee versus legacy executions without rollout in `specs/064-rollout-approval/plan.md`, raised by `claude-agent/sonnet` (artifact review, round 2); opt-in compatibility is already explicitly required and this cannot be changed in the review round.
- [ ] T031 [follow-up] needs decision: distinguish previous-run PRs when a branch is reused in `apps/orchestrator/src/domain/merge.ts`, raised by `claude-agent/sonnet` (code review, round 1); a new model for historical PR ownership is beyond this gate.
- [ ] T032 [follow-up] needs decision: add an operator exit from a resource-check hold in `apps/orchestrator/src/domain/merge.ts`, raised by `claude-agent/sonnet` (code review, round 1); the approved recovery is a valid replacement check, and another exit needs its own policy.
- [ ] T033 [follow-up] needs decision: include other discovered open PRs in the permanently held run's records in `apps/orchestrator/src/domain/merge.ts`, raised by `claude-agent/sonnet` (code review, round 1); retaining these additional read-only details is beyond the required external-merge record.
- [ ] T034 [follow-up] needs decision: decide whether generated rollout pairs should enter the artifact library on every revision in `apps/studio/src/app/handle-fact.ts`, raised by `claude-agent/sonnet` (rebase review, round 1); excluding them changes the approved library policy, while retained drafts consume the existing limits.

## Dependencies and execution order

T001–T004 precede both stories. US1 can be tested through Studio independently of the merge watcher. US2 depends on the shared document and selected-step fact but can use simulated approved facts before the Web viewer is complete. T014–T016 affect separate ports and may proceed in parallel once their interfaces are fixed. Finish both stories before verification. Before the later maintainer merge, rerun `bun run check` locally and paste its summarized output in the PR.

## Implementation strategy

Start with tests and the shared document, finish Studio's approval boundary, then the frozen execution identity and pre-merge evidence. Preserve legacy behavior throughout. Use only simulated providers and local stand-ins; the later stacked slice implements the controller and full demonstration.

## Phase 6: Convergence

- [x] T030 Restrict resolution of execution stops in the Orchestrator to manual merge outcomes, so a resolution request cannot free a rollout hold per FR-007 and FR-012 (contradicts).
