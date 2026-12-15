# Tasks: Orchestrator alerts provider

## Setup

- [x] T001 Rebase `048-orchestrator-plugin-alerts` on the opened `045-orchestrator-plugins-base` and inspect final schemas and kit in `packages/contracts/src/`.
- [x] T002 Compare [plan.md](plan.md) with final base, resolve contract gaps with the lead and update `specs/048-orchestrator-plugin-alerts/`.

## US1 — Send and observe

**Independent test:** all three providers send, observe and prevent duplicates; disk survives recreation.

- [x] T003 [US1] Write the shared alert behavior suite using the foundation kit in `apps/orchestrator/src/testing/`, covering identity, replay, conflicts, unknown operations and supplied time.
- [x] T004 [US1] Implement the in-memory provider and run the suite in `apps/orchestrator/src/testing/` and `apps/orchestrator/test/`.
- [x] T005 [US1] Implement the disk provider and run that same suite against real temporary disk, concurrent requests, hostile and case-variant IDs, corruption, interrupted sends and a restarted provider in `apps/orchestrator/test/integration/`.
- [x] T006 [US1] Implement the no-network external-service mock and run that same suite in `apps/orchestrator/test/integration/`.

## US2 — Safe uncertainty

**Independent test:** host returns hold or refusal for all named failure cases and reconciliation does not repeat a send.

- [x] T007 [US2] Test timeout, provider error, absent, late, future, freshness boundaries, pending, failed, unknown, malformed and mismatched results using test wrappers in `apps/orchestrator/test/` and `apps/orchestrator/test/integration/`.
- [x] T008 [US2] Test missing package, incorrect version, isolated variables and uncertain send reconciliation using `apps/orchestrator/test/integration/`.
- [x] T009 [US2] Prove CI-001 and CI-002 with mutations and restore code, recording evidence in `specs/048-orchestrator-plugin-alerts/`.

## US3 — Conformance

**Independent test:** the exact same alert suite and foundation kit pass on every provider.

- [x] T010 [US3] Wire each provider to the identical suite and foundation kit in `apps/orchestrator/test/` and `apps/orchestrator/test/integration/`.

## Delivery

- [x] T011 Update affected Product, Architecture, Status and contributing docs in `docs/`; visually capture and review every changed site page using browser-pool.
- [x] T012 Run `/speckit.analyze` with the `quatilo-review` skill before implementation; resolve in-scope findings under its rules.
- [x] T013 Run `/speckit.converge` and post-converge `quatilo-review`; record findings and follow-ups in `specs/048-orchestrator-plugin-alerts/`.
- [ ] T014 Run `bun run check:fast`, `bun run check` and `bun run test:integration`, record timings and evidence in the PR.
- [x] T015 Open PR targeting `045-orchestrator-plugins-base`, link the base PR, and present the delegated decisions as proposals. Done in PR #90.

## Dependencies and strategy

T001–T002 and T012 precede implementation T003–T011. T003 precedes T004–T006; T007–T010 follow the relevant providers. T013–T015 follow implementation. US1 is the MVP; US2 is required for safety; US3 proves provider equivalence. The disk and service mock can be developed independently after T003.

## Follow-ups from review

- [x] T016 [follow-up] Design resolved by the lead's decision: derive alert operation identity from the alert and message digest. Enforcement and replay verification belong to the launch caller in T021; the foundation observe contract remains unchanged.
- [x] T017 [follow-up] Resolved by the lead: replace the duplicate disk strategy with a local service mock using an independent event log, preserving the shared contract suite.
- [ ] T018 [follow-up] needs decision: strengthen the static no-network check to cover indirect imports and dynamic calls at `apps/orchestrator/test/integration/alerts-provider.contract.test.ts:28`, raised by claude-agent/sonnet (code review, rounds 1 and 2); this is additional hardening outside the simulation boundary.
- [ ] T019 [follow-up] needs decision: recover truncated simulated records, a torn mock service log or an orphaned mock service lock rather than holding indefinitely at `examples/alerts-disk-plugin/index.js:15` and `examples/alerts-mock-plugin/index.js:5`, raised by claude-agent/sonnet (code review); a recovery mechanism exceeds the review fix limit.
- [ ] T020 [follow-up] needs decision: isolate mutation runs from the working tree so forced termination cannot leave a mutant at `scripts/prove-alerts-invariants.ts:1`, raised by claude-agent/sonnet (code review, round 2); isolation adds a mechanism outside the review fix limit.
- [x] T021 [follow-up] high: the launch PR must derive every alert operation from its alert ID and the digest of its exact message, and test replay from facts, send and observation using that identity; the raw host accepts arbitrary IDs and cannot enforce this rule. Resolved by spec 052: recording and replay reject an alert operation that does not match the identity derived from the alert ID and message digest.
