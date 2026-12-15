# Tasks: Launch A/B comparison

## Phase 1: Evidence and contracts

- [x] T001 Define Comparison and Promotion in Concepts. Define the exact experiments result request and response, comparison fact and launch contract changes; regenerate schemas and test compatibility with existing facts and responses (FR-001–FR-002).
- [x] T002 Verify result identity, freshness, sample and anomaly constraints in the capability boundary and simulated providers; test zero, negative values, overflow, legacy responses, mismatch and incomplete evidence (FR-001).

## Phase 2: Orchestrator

- [x] T003 Read and persist the full-window comparison after the verified final check. Hold on invalid results, continue protection and open the matching request only while eligible. Exercise restart before recording a result, no duplicate request after recording, and resuming a 071 launch (FR-001–FR-003).
- [x] T004 Revalidate authorization, current request, freshness, exact result and protection before promotion. Persist and reconcile the full-exposure flag effect and experiment end; keep or release ownership at the correct boundary. Test a late change to the sample counts, stale and concurrent duplicate decisions, and distinct operation IDs (FR-003–FR-005).
- [x] T005 Cover a healthy or failed protection check before promotion, service-only checks and holds after promotion has been requested, restart during its unsettled effect, independent alert on a fixed-split group breach and a person's disable that waits for the prior effect (FR-005).

## Phase 3: Studio and Studio Web

- [x] T006 Expose allowlisted comparison evidence and criteria without raw provider errors or hashes, authorize promotion against the current request, include it in Needs me and preserve archive and disable behavior (FR-002–FR-005).
- [x] T007 Show A and B, sample counts and delta in the launch view, with current promotion or disable affordances; extend the shared Studio API and rendering tests (FR-002–FR-004).

## Phase 4: Evidence and delivery

- [x] T008 Exercise the disposable launch and comparison path, missing data, the current human decision, and restart after a lost provider response while a competitor waits for the same resources. Run the two critical invariant mutations and produce disposable-browser captures (FR-006).
- [x] T009 Update the architecture and Studio contracts, Build status and changed instructions. Converge, run the synthetic checks including `docs:check`, focused integrations and disposable-browser review of all changed pages. Complete code review and open a PR without merging, on #112's branch while it is open or on `main` after it merges. The full suite runs once on the merge-queue head.

## Follow-ups from review

- [ ] T010 [follow-up] needs decision: add a reminder or deadline while waiting for a person with the area held (`spec.md`, FR-003), raised by `claude-agent/sonnet` (artifact review, round 1); the approved fixed-split lifecycle does not define reminders or expiry.
- [ ] T011 [follow-up] needs decision: add a completion notification (`contracts/comparison.md`), raised by `claude-agent/sonnet` (artifact review, round 1); the current feature shows progress and terminal outcome in Studio.
