# Analysis: The Studio web app shows the cycle

`/speckit.analyze` on `spec.md`, `plan.md`, `tasks.md` and `contracts/navigation.md`, with the artifact review of the `quatilo-review` skill. Delegated mode: no person could answer, and the session that started the spec asked to go on unless a question needed the maintainer.

## Review round 1: artifact review of specs/014-app-cycle-view

| Reviewer | Model | Session | Dispatched | Started | Finished | Findings |
| -------- | ----- | ------- | ---------- | ------- | -------- | -------- |
| 1 | openai/gpt-6.1-sol | ses_da8c1d7eaffe891JnRj0s2fqQm | 2026-12-08T20:00:10Z | 2026-12-08T20:00:23Z | 2026-12-08T20:00:35Z | 3 |
| 2 | claude-agent/sonnet | ses_da8c1b7f2ffeqn9bmvg2s4sq5m | 2026-12-08T20:00:10Z | 2026-12-08T20:00:30Z | 2026-12-08T20:00:30Z | 7 |

| ID | Scope | Severity | Finding | Location | Found by | Decision |
| -- | ----- | -------- | ------- | -------- | -------- | -------- |
| R1-1 | in scope | high | A navigation file imported as JSON that is not valid JSON fails the build, so the promised fallback cannot happen | plan.md:13 | gpt-6.1-sol | fix: imported as text and parsed by the domain; not-JSON is a problem |
| R1-2 | in scope | medium | A flow named by two stages makes an artifact's stage ambiguous | contracts/navigation.md, spec.md:15 | both | fix: a flow belongs to one stage, checked |
| R1-3 | in scope | blocker | Delegated recommendations taken as settled answers | spec.md:13 | gpt-6.1-sol | rejected: the starting session told this one to bring only questions that need the maintainer and go on otherwise; the heading now says so, and the pull request lists each choice |
| R1-4 | in scope | medium | "Finished, next flow not started" is wrong for the last journey flow and for a flow outside the journey | spec.md:21, FR-007 | sonnet | fix: the column is "Finished", its cards say what can come next |
| R1-5 | in scope | medium | The reads behind stages and boards are not stated | plan.md:21 | sonnet | fix: `GET /artifacts` carries the flow runs; reads listed per screen |
| R1-6 | in scope | low | The title cache could carry one account's titles to another | plan.md:43 | sonnet | fix: per account, emptied on sign-out |
| R1-7 | in scope | low | Stage start buttons lack the "requires none" rule | spec.md:119 | sonnet | fix |
| R1-8 | in scope | low | Section ids not validated like stage ids | contracts/navigation.md | sonnet | fix: same pattern |
| R1-9 | in scope | low | Reading-time rounding unspecified; tests for a hidden primary action and a missing stage route not listed | spec.md:19, tasks.md | sonnet | fix |
| R1-10 | out of scope | | The title's fallback to history; the file not reloadable at run time | spec.md:18, contracts | sonnet | needs decision: not taken; restart is how the file is read |

Verdict: fix and run round 2 (R1-1 high).

## Review round 2: artifact review of specs/014-app-cycle-view

| Reviewer | Model | Session | Dispatched | Started | Finished | Findings |
| -------- | ----- | ------- | ---------- | ------- | -------- | -------- |
| 1 | openai/gpt-6.1-sol | ses_da8c05c0effeKAJ3XR3yJvb63e | 2026-12-08T20:01:48Z | 2026-12-08T20:02:00Z | 2026-12-08T20:02:25Z | 2 |
| 2 | claude-agent/sonnet | ses_da8c03a59ffe0da88iHanvoXlM | 2026-12-08T20:01:48Z | 2026-12-08T20:02:08Z | 2026-12-08T20:03:10Z | 7 |

| ID | Scope | Severity | Finding | Location | Found by | Decision |
| -- | ----- | -------- | ------- | -------- | -------- | -------- |
| R2-1 | in scope | blocker | The spec chooses JSON and compares it with YAML; technology belongs to the plan | spec.md:22 | gpt-6.1-sol | fix (mechanical): the spec says only where the file lives and that it falls back; JSON and why move to the plan |
| R2-2 | in scope | medium | The title cache per account has no test | tasks.md:25 | gpt-6.1-sol | fix: a pure cache function with tests (T005), used by the app (T009) |
| R2-3 | in scope | medium | An artifact of a stage at a step no board column lists sits in no column | spec.md:17 | sonnet | fix: a column Other steps |
| R2-4 | in scope | medium | Shell and the start actions have no test | tasks.md:25 | sonnet | fix: render tests and one start sequence on the fake |
| R2-5 | in scope | medium | Only titles from finished steps can be final | plan.md:43 | sonnet | fix: only those are kept; others read again per screen change |
| R2-6 | in scope | low | Where the test of the shipped file lives | tasks.md:24 | sonnet | fix: under `test/integration/`, in `cycle-page.test.tsx` beside the cycle's render tests |
| R2-7 | in scope | low | The text import of invalid JSON was not verified | plan.md:13 | sonnet | fix: verified on Bun 1.4.5 and said so |
| R2-8 | in scope | low | Duplicates in the journey and the board, empty labels and `maxWords` not listed | contracts/navigation.md | sonnet | fix: journey and board pairs each once; tests listed |
| R2-9 | in scope | low | No loading state before the flows arrive | plan.md:43 | sonnet | fix |
| R2-10 | out of scope | | More aggressive caching or pagination if the pilot grows | plan.md:21, spec.md:134 | sonnet | needs decision: not needed at pilot scale |

Verdict: the extra round's findings were fixed as mechanical corrections or within the spec's intent; no third round, as the skill says. Remaining out-of-scope items are follow-ups.

## Coverage

Every functional requirement has a task: FR-001 and FR-002 (T001, T008), FR-003 (T010), FR-004 and FR-005 (T002, T011), FR-006 (T003, T012), FR-007 (T004, T013), FR-008 (T005, T014), FR-009 (T006, T015), FR-010 (T005, T009), FR-011 (no task: nothing in Studio changes; the code review checks it), FR-012 (each domain task), FR-013 (every screen task).

## Convergence

`/speckit.converge` after T001 to T018: every functional requirement and acceptance scenario has its code and a test or a capture; no task was added. Two artifacts were aligned with what was built, as mechanical corrections: the meter's scenario counts 3 fields, as its fixture, and FR-003 says the coming stage's text shows on Home while the sidebar marks it as coming.

## Code review round 1: code review of the branch diff from 817516b

After the full `bun run check` passed on ca3f3cd.

| Reviewer | Model | Session | Dispatched | Started | Finished | Findings |
| -------- | ----- | ------- | ---------- | ------- | -------- | -------- |
| 1 | openai/gpt-6.1-sol | ses_da897eb7fffeMgqILQ0dl5HLLg | 2026-12-08T20:45:54Z | 2026-12-08T20:46:11Z | 2026-12-08T20:46:59Z | 3 |
| 2 | claude-agent/sonnet | ses_da897b90bffeBI8e6eId1xW6ui | 2026-12-08T20:45:54Z | 2026-12-08T20:46:22Z | 2026-12-08T20:47:48Z | 3 |

| ID | Scope | Severity | Finding | Location | Found by | Decision |
| -- | ----- | -------- | ------- | -------- | -------- | -------- |
| C1-1 | in scope | medium | Home, boards and sections showed "Loading" or stale data when the artifacts or flows read failed after the flows had arrived | screens/Home.tsx, screens/Board.tsx | gpt-6.1-sol | fix: the refusal shows above what was read before; render test |
| C1-2 | in scope | medium | A refused title read kept an earlier draft title, against FR-010 | cycle-hook.ts, domain/cycle.ts `withTitles` | gpt-6.1-sol | fix: a refused read drops the title and is read again; domain test |
| C1-3 | in scope | medium | How it works said "Loading the catalog…" forever when the catalog read was refused | screens/HowItWorks.tsx | gpt-6.1-sol | fix: the refusal shows instead; render test |
| C1-4 | in scope | low | T008 and R2-6 named different test files | tasks.md, analysis.md | sonnet | fix: both name `cycle-page.test.tsx` |
| C1-5 | in scope | low | The spec said implemented while T019 was open | spec.md, tasks.md | sonnet | fix: T019 checked once this round and the check passed |
| C1-6 | in scope | low | A read in flight at sign-out could still set the old account's answers | cycle-hook.ts | sonnet | fix: `reload` invalidates earlier reads before returning without a token |
| C1-7 | out of scope | | The artifact screen reads flows, artifacts and titles again on each change signal | screens/Artifact.tsx | sonnet | needs decision: T022 |
| C1-8 | out of scope | | Only the first running flow run is read for the next action | domain/cycle.ts | sonnet | rejected: Studio holds an artifact to one flow run going at a time (docs/architecture/studio.md, "One thing at a time") |

Verdict: pass (no in-scope blocker or high); the medium and low findings were fixed within the files the change touches.
