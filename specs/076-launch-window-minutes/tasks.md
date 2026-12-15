# Tasks: Launch windows in minutes

- [x] T001 Add the two exclusive schedule forms to the shared rollout contract. Cover legacy and minute forms, partial and mixed pairs, both pairs, and zero, negative and fractional minutes.
- [x] T002 Use the approved schedule at admission, exposure, and every protection check. Test exact, non-dividing and longer-than-window intervals, an invalid final protection check, and existing stored day/hour schedules. Prove the short-window boundary with disposable Studio, the Orchestrator and simulated providers; Studio must refuse an invalid schedule.
- [x] T003 Update the rollout contract and its Studio and Orchestrator references, example skills, Orchestrator architecture and Build status. Prod workspace changes are delivered separately. Run verification and reviews before opening the PR for the merge queue.

## Follow-ups from review

- [ ] T004 [follow-up] needs decision: enforce both minute field names in the static example skill checks (`apps/studio/test/example-workspace.test.ts`), raised by `claude-agent/sonnet` (code review, round 1); existing checks and tested skill text are sufficient for this change.
- [ ] T005 [follow-up] needs decision: replace partial rollout casts with full fixtures (`apps/orchestrator/test/domain/managed-launch.test.ts`), raised by `claude-agent/sonnet` (code review, round 1); the existing tests exercise the intended fields.
