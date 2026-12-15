# Tasks: Durable launch with protection

## Phase 1: Contracts and durable state

- [x] T001 Extend and export managed launch facts including `launch.progress-changed` and Studio's `launch.decision-requested` in `packages/contracts`; keep legacy schemas readable. Add the Studio-only and person-actor checks in `packages/fact-log` and test them with the adapters (FR-001, FR-008, FR-009).
- [x] T002 Add the Orchestrator projection migration, store methods, fake and shared contract suite. Cover admission uniqueness, atomic writes, FIFO claims and due state on both stores (FR-001, FR-002, FR-004, FR-008).
- [x] T003 Add and validate the service guardrail through the `apps/orchestrator` workspace files; test legacy files and selected launches without readable policy (FR-004, FR-007).

## Phase 2: Orchestrator

- [x] T004 Test and implement admission and person decision handling in `apps/orchestrator`: ordered replay and catch-up, frozen approval, current request, permission and action, with reader composition in `serve` (FR-001, FR-002, FR-009).
- [x] T005 Test and implement durable startup, split and flag targeting, resource conflicts across different areas and after restart, scheduled and final protection, and continued checks while awaiting comparison (FR-003–FR-005, FR-010).
- [x] T006 Test and implement scoped off and end effects, independent alert, service-wide holds and uncertain-result observation; prove no deployment reversal is issued (FR-005–FR-008).

## Phase 3: Studio and reference client

- [x] T007 Test and implement Studio launch details and request acceptance against ordered facts, recording signed-in actor and roles, refusing stale and unauthorized requests (FR-009).
- [x] T008 Test and implement Studio artifact activity projection, list refresh, archive eligibility through admission and launch, and shared pending filter; preserve the stopped execution resolution contract (FR-009).
- [x] T009 Extend `apps/studio-web` API, fake and shared tests; show queue, schedule, readings, hold, permitted actions and outcomes through the existing route shell (FR-010).

## Phase 4: Evidence and delivery

- [x] T010 Add and run the disposable end-to-end scenario and its runnable guide: Studio pair, approval, execution, local merge, timed launch, restart and a protected or person-decision outcome (FR-011).
- [x] T011 Prove CI-001–CI-003 with separate mutations and record focused integration, check timings and visual review in a disposable browser. Update affected agent instructions, workspace docs, contracts, terminology, facts and activity lists, and Build status.
- [x] T012 Run convergence and the required code review, open the PR above spec 064 (on `main` if 064 has merged) and record that the full integration suite runs once on the rebased head in the merge queue. Do not merge.
- [x] T021 Retain flag and experiment ownership until all previously requested exposure effects settle. Verify late targeting completion, then confirm flag off and experiment end before releasing ownership (FR-003, FR-006, FR-008). Approved for this PR after code review round 2.

## Follow-ups from review

- [ ] T013 [follow-up] needs decision: consider a way to free an area while a treatment still awaits comparison (`spec.md`, US3), raised by `claude-agent/sonnet` (artifact review, round 1); the approved flow retains the area until the launch closes.
- [ ] T014 [follow-up] needs decision: consider isolating service-wide readings between experiments (`spec.md`, US2), raised by `claude-agent/sonnet` (artifact review, round 1); the shared service reading deliberately measures the whole service in this feature.
- [ ] T015 [follow-up] needs decision: consider blocking an execution rerun while its earlier launch still runs (`docs/architecture/studio.md`), raised by `claude-agent/sonnet` (artifact review, round 2); provider and area claims preserve safety without changing eligibility to rerun an execution.
- [ ] T016 [follow-up] needs decision: consider associating service-wide requests with a shared incident (`contracts/controller.md`), raised by `claude-agent/sonnet` (artifact review, round 2); clearing several launches with one person's answer would change request identity and decision scope.
- [ ] T017 [follow-up] needs decision: add definitive not-applied evidence for launch effects in the capability contracts (`apps/orchestrator/src/app/watch-launches.ts`), raised by `claude-agent/sonnet` (code review, round 1); an `unknown` observation cannot safely authorize replay of an uncertain effect.
- [ ] T018 [follow-up] needs decision: consider coalescing repeated unsuccessful alert observations (`apps/orchestrator/src/app/watch-launches.ts`), raised by `claude-agent/sonnet` (code review, round 1); changing evidence retention for failures affects the audit history.
- [ ] T019 [follow-up] needs decision: consider operator guidance for a queue waiting behind a configuration hold (`apps/orchestrator/src/domain/managed-launch.ts`), raised by `claude-agent/sonnet` (code review, round 1); changing the queue or guidance is separate from preserving admission order.
- [ ] T020 [follow-up] needs decision: record a safe disposition for an inconsistent historical admission (`apps/studio/src/domain/archive.ts`), raised by `claude-agent/sonnet` (code review, round 1); it requires a new disposition contract rather than using a falsely confirmed protection fact.
- [ ] T022 [follow-up] needs decision: define how to confirm protection when the experiment never started (`apps/orchestrator/src/domain/managed-launch.ts`), raised by `claude-agent/sonnet` (code review, round 2); it depends on evidence about a missing or unapplied provider effect (T017).
- [ ] T023 [follow-up] needs decision: consider a narrower public projection of protection-reading policy (`apps/studio/src/domain/launch.ts`), raised by `claude-agent/sonnet` (code review, round 2); this changes which evidence an API reader sees.
