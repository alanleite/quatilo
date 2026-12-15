# Tasks: Resolve a stopped execution

## Phase 1: Contract and decisions

- [x] T001 Add a person-authored resolution fact and exported schema.
- [x] T002 Test and implement authorization, note and duplicate decisions.
- [x] T003 Record the fact transactionally under the artifact lock.
- [x] T004 Consume the fact in the Orchestrator, releasing only the stopped run.
- [x] T005 Preserve stop reason and resolution in artifact activity and history.

## Phase 2: Visibility and interaction

- [x] T006 Add a stopped-execution filter before `/v1` pagination and tests.
- [x] T007 Add pending status, reason and resolution control to Studio Web.
- [x] T008 Add a Home filter and tests for stopped and resolved runs.
- [x] T009 Update API contracts, architecture and Build status.

## Phase 3: Verify

- [x] T010 Test concurrency, stale requests, delayed processing, archive and
  restart, including both stop reasons, a crash/replay, mismatched identities
  and roles changed before consumption followed by rejection and a new
  authorized request.
- [x] T011 Prove critical tests fail without the protected behavior.
- [x] T012 Run checks, queued integration, visual captures and reviews.
- [x] T013 Converge and open the PR without merging.

## Follow-ups from review

- [ ] T014 [follow-up] needs decision: Include the pending acknowledgement in
  `/v1` list items at `apps/studio/src/domain/list.ts:34`, raised by
  `claude-agent/sonnet` (code review, round 1); the list already includes the
  stop, and the acknowledgement state is available on the artifact.
- [ ] T015 [follow-up] needs decision: Consider notifying restart-role holders
  outside Studio when an execution stops at
  `apps/orchestrator/src/domain/decisions.ts:221`, raised by
  `claude-agent/sonnet` (code review, round 1); external delivery is a separate
  capability from the recorded pending request.
