# Tasks: GitHub merge policy per service

## Phase 1: Setup

- [x] T001 Specify and plan GitHub review and per-service method.

## Phase 2: Implement and prove

- [x] T002 [US1] Prove required review and requested changes wait in the code-host stand-in and document GitHub ruleset configuration.
- [x] T003 [US2] Add strict workspace validation and carry the selected method and target branch through the merge action.
- [x] T004 [US2] Validate policy and send the selected method only when permitted. Verify all methods, changes to head or base, conflicts between active rules, incomplete or malformed policy, definite refusals, and the unconfigured request using the fake and stand-in.
- [x] T005 Update workspace, CodeHost and site contracts and Build status.

## Phase 3: Converge

- [x] T006 Run focused integration, critical invariant mutations, synthetic check and site visual review; converge and review before opening the PR.

## Dependencies & Execution Order

T002 is independent of method selection. T003 feeds T004; T005 and T006 complete verification.

## Follow-ups from review

- [ ] T007 [follow-up] needs decision: consider caching or rate-limit mitigation for policy reads at `apps/orchestrator/src/adapters/github-code-host.ts:150`, raised by `claude-agent/sonnet` (artifact review, round 1); the feature needs neither to preserve the current merge policy, and cached permission would need a freshness rule.
- [ ] T008 [follow-up] needs decision: consider walking all pages of a branch's active rules at `apps/orchestrator/src/adapters/github-code-host.ts:177`, raised by `claude-agent/sonnet` (code review, round 1); the current preflight deliberately refuses a potentially incomplete listing.
