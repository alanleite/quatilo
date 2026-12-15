# Tasks: Close Pilot verification gaps

- [x] T001 [FR-001] Add and provision the example registry offline. Verify validation before and after preparation, external state paths and fresh, missing and stale resource evidence. Keep all named example-based integration fixtures runnable.
- [x] T002 [FR-002] Add the mockup field and verify both spec skills name its file. Add the example form and verify its required input and direct approval through the API.
- [x] T003 [FR-003] Run the managed healthy/promotion, protection-breach and missing-evidence scenarios through `launch:simulation`, asserting the outcomes and capturing the labeled simulated facts.
- [x] T004 [FR-004] Cover loaded current and historical pins and the Studio Web Resolved click. Verify the execution identity and note reach its HTTP adapter and render confirmation or refusal. This is control proof, not a Pilot journey.
- [x] T005 [FR-005] Update Build status, Releases, the Pilot update, the example README, `apps/orchestrator/AGENTS.md` and `docs/contributing/how-we-work.md`. Record how to run the retained legacy test.
- [x] T006 [SC-004] Run synthetic checks, focused integration and site visual review. Verify that the acceptance criteria are reached through the named entry points.

## Follow-ups from review

- [ ] T007 [follow-up] needs decision: add lost-response, unknown-effect and stale-approval cases to the simulation command, raised by `claude-agent/sonnet` (artifact review, round 1); those cases have separate tests and are outside the requested three scenarios.
- [ ] T008 [follow-up] needs decision: rename the legacy replay test to distinguish it from the managed simulation, raised by `claude-agent/sonnet` (artifact review, round 1); the two commands are documented and the legacy test retains its existing name.
- [ ] T009 [follow-up] needs decision: rename `outsiderBearer` in `apps/orchestrator/test/integration/orchestrator.e2e.test.ts`, raised by `claude-agent/sonnet` (code review, round 1); the name predates the use of that account for product approval, and changing the existing tests is cosmetic.
- [ ] T010 [follow-up] needs decision: handle a resolution port that throws in `apps/studio-web/src/adapters/page/screens/ArtifactEvents.tsx`, raised by `claude-agent/sonnet` (code review, round 1); the HTTP adapter returns refusals, and a change to handling unexpected port defects is outside this control proof.
