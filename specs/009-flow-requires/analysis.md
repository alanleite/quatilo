# Analysis: A flow requires other flows

`/speckit.analyze` with the `quatilo-review` skill, in delegated mode.

## Review round 1: artifact review of specs/009-flow-requires

| Reviewer | Model | Session | Dispatched | Started | Finished | Findings |
| -------- | ----- | ------- | ---------- | ------- | -------- | -------- |
| A | openai/gpt-6.1-sol | ses_da975c61cffeGzzBWUJcomx2kq | 2026-12-08T16:43:38Z | 2026-12-08T16:43:51Z | 2026-12-08T16:44:17Z | 2 |
| B | claude-agent/sonnet | ses_da975a380ffeJHrLKOH0h9IiVZ | 2026-12-08T16:43:38Z | 2026-12-08T16:44:03Z | 2026-12-08T16:45:30Z | 3, and 2 out of scope |

| ID | Scope | Severity | Finding | Location | Found by | Decision |
| -- | ----- | -------- | ------- | -------- | -------- | -------- |
| F1 | in scope | medium | The browser walk and SC-005 expect a flow to wait for `Idea` on an artifact whose `idea` is not finished, but that artifact has `idea` going, so it answers `flow-run-going`; `requirements-unmet` on an existing artifact needs a third flow that finished | spec.md SC-005, quickstart.md:19, tasks.md T016 | A, B | fix (mechanical): the walk uses the contract suite's workspace with a third flow, and SC-005, quickstart and T016 say what each state shows |
| F2 | in scope | medium | CI-002's proof (count a running run as finished) is masked by `flow-run-going`, which comes first | plan.md:35 | A | fix (mechanical): the proof lets any finished run meet a requirement and the test uses an artifact where only a third flow finished |
| F3 | in scope | low | `flow-already-ran` described as "finished" in the contract and data model, "going or finished" in the spec | contracts/api-change.md:7, data-model.md:24 | B | fix (mechanical): "going or finished, a going one answering `flow-run-going` first" |
| F4 | in scope | low | No test for an artifact read with an invalid catalog, nor for the store reading an old flow copy | tasks.md T006, T007 | B | fix (mechanical): both tests named in T006 and T007 |
| O1 | out of scope | | `startable` on the list too | spec.md Assumptions | B | rejected: a deliberate choice (research R4) |
| O2 | out of scope | | Two starts on a new artifact race only on their own new rows | spec.md Edge Cases | B | rejected: the reviewer says no change is needed |

Verdict: pass. No blocker or high finding; the medium and low findings were mechanical corrections of the artifacts to what the spec already says, applied without a design change.

Follow-ups from review: none.

## Coverage

Every functional requirement maps to a task: FR-001 to FR-003 to T001 and T002; FR-004 to FR-008 and FR-007a to T003, T004, T007 and T008; FR-009 to FR-011 to T005 and T007; FR-012 to T014; FR-013 to FR-015 to T009 to T012; FR-016 to T013. The critical invariants map to T002 (CI-003) and T007 (CI-001, CI-002, CI-004), with their proofs in T015.

## Review round 1: code review of the branch diff from 714f6cc

| Reviewer | Model | Session | Dispatched | Started | Finished | Findings |
| -------- | ----- | ------- | ---------- | ------- | -------- | -------- |
| A | openai/gpt-6.1-sol | ses_da965e675ffeBxG86fw31QqFK3 | 2026-12-08T17:00:40Z | 2026-12-08T17:01:12Z | 2026-12-08T17:02:12Z | 1 |
| B | claude-agent/sonnet | ses_da965ad64ffeY0cib2iKuls1Ze | 2026-12-08T17:00:40Z | 2026-12-08T17:01:25Z | 2026-12-08T17:03:10Z | 0, and 2 out of scope |

| ID | Scope | Severity | Finding | Location | Found by | Decision |
| -- | ----- | -------- | ------- | -------- | -------- | -------- |
| C1 | in scope | medium | A flow the person chose stays selected after a refresh removes it from the startable flows, so Start sends a flow Studio no longer offers | apps/studio-web/src/adapters/page/screens/Artifacts.tsx:33 | A | fix: `chosenFlow` in `src/domain/artifacts.ts` keeps the choice only while it is offered, tested in `test/domain/artifacts.test.ts`; the test fails with the old rule |
| O1 | out of scope | | The `requirements-unmet` sentence ends with a colon and relies on the problems after it | apps/studio-web/src/domain/refusal.ts:26 | B | rejected: `refusalText` always appends the problems, and Studio always sends the missing ids with this code |
| O2 | out of scope | | A future flow run state such as abandoned would be blocked for good by `flow-already-ran` | apps/studio/src/domain/requires.ts:19 | B | needs decision: T018 |

Verdict: pass. The one in-scope finding was medium and is fixed; the full `bun run check` ran again after the fix.

Follow-ups from review: T018 (needs decision, requires.ts:19, claude-agent/sonnet).
