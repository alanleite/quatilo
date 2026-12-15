# Analysis: spec 018

Delegated mode: no person answers this session, so the artifact review's fixes below were applied as corrections within the design the spec already states; none adds a requirement, a component or a decision.

## Review round 1: artifact review of `specs/018-workspace-models`

| Reviewer | Model | Session | Dispatched | Started | Finished | Findings |
| -------- | ----- | ------- | ---------- | ------- | -------- | -------- |
| 1 | openai/gpt-6.1-sol | ses_da83e2df3ffeZb1U4NI5vR7yE5 | 2026-12-08T22:23:57Z | 2026-12-08T22:24:11Z | 2026-12-08T22:24:43Z | 1 |
| 2 | claude-agent/sonnet | ses_da83e0b7affejsEFnc4QSHH5FD | 2026-12-08T22:23:57Z | 2026-12-08T22:24:20Z | 2026-12-08T22:25:12Z | 6 |

| ID | Scope | Severity | Finding | Location | Found by | Decision |
| -- | ----- | -------- | ------- | -------- | -------- | -------- |
| A1 | in scope | high | After the switch, the session still shows the primary's failure until the fallback's first call, so a poll could end the run `provider-failed` before the fallback ran | data-model.md, tasks.md T006 | sonnet | fix: `snapshot` takes `since`, the resume message's id, and only later messages count; the Runner reads no snapshot between interrupt and resume; T006 tests a first poll that still shows the primary's failure |
| A2 | in scope | medium | The Runner's own interrupt ends the session `interrupted`, which could read as an error; the waiting path had no test of its order | data-model.md, tasks.md T006 | sonnet | fix: the interrupt precedes the resume message, so it is never read; T006 tests interrupt, switch, resume in order and a retry under 30 seconds |
| A3 | in scope | medium | A timeout during the switch had no planned test | tasks.md T006 | sol, sonnet | fix: T006 covers a cancel or the timeout during the switch |
| A4 | in scope | low | The provider's message may echo part of a key | spec.md FR-015 | sonnet | fix: runs of 24 or more key-like characters are replaced by `…` before the cut |
| A5 | in scope | low | The provider pattern and the thinking's length were only in the contract | spec.md FR-001, FR-002 | sonnet | fix: both stated in the requirements |
| A6 | in scope | low | When the adapter reads the messages was circular | data-model.md, plan.md | sonnet | fix: the last 10 messages on every complete snapshot, since the status says `running` while OpenCode waits for a retry |
| A7 | out of scope | | "About 15 source files" is an estimate | plan.md | sonnet | rejected: an estimate, not a requirement |
| A8 | out of scope | | A `provider-failed` attempt retries on a primary still limited and spends its attempts in seconds | research.md R8 | sonnet | rejected: the maintainer's return policy ("each session starts with its primary") |

Verdict: fix and run round 2.

Follow-ups from review: none.

## Review round 2: artifact review of `specs/018-workspace-models`

| Reviewer | Model | Session | Dispatched | Started | Finished | Findings |
| -------- | ----- | ------- | ---------- | ------- | -------- | -------- |
| 1 | openai/gpt-6.1-sol | ses_da83bddb9ffep3qLPbW2HWvc3c | 2026-12-08T22:26:31Z | 2026-12-08T22:26:43Z | 2026-12-08T22:27:07Z | 0 |
| 2 | claude-agent/sonnet | ses_da83bba5effeluhvAgiOlAHs7M | 2026-12-08T22:26:31Z | 2026-12-08T22:26:52Z | 2026-12-08T22:28:20Z | 5 |

| ID | Scope | Severity | Finding | Location | Found by | Decision |
| -- | ----- | -------- | ------- | -------- | -------- | -------- |
| B1 | in scope | medium | The example declares `opencode-go`, and the Studio end-to-end test's credentials were described as `openrouter` only | tasks.md T014 | sonnet | fix: T014 says those credentials hold `opencode-go` too, which the Runner's test credentials already do, and updates `apps/studio/AGENTS.md` |
| B2 | in scope | medium | A refused interrupt and a resume proven not to arrive had no rule and no test | spec.md FR-013, tasks.md T006 | sonnet | fix: both end `provider-failed`, tested in T006 |
| B3 | in scope | medium | How "after the resume message" is decided was not stated | data-model.md, tasks.md T007 | sonnet | fix: the adapter walks OpenCode's newest-first order to the resume message's id, never comparing ids; T007 proves it on the pinned image with no paid call |
| B4 | in scope | low | The mask covers only runs of 24 or more characters | spec.md FR-015 | sonnet | rejected: the facts are internal and the dashboard masks again; the reviewer marked no fix as required |
| B5 | in scope | low | A run that fell back but has no result yet was not marked on the dashboard | spec.md FR-018, tasks.md T013 | sonnet | fix: marked from the `run.model-fallback` fact too |
| B6 | out of scope | | The dashboard's AGENTS.md not in T015 | tasks.md | sonnet | fix (mechanical): added to T015 |
| B7 | out of scope | | One context limit for a fallback with another window | spec.md FR-009 | sonnet | needs decision: T018 |
| B8 | out of scope | | A variant id with `_` or uppercase would be refused | data-model.md | sonnet | rejected: every variant the pinned image lists for both providers is lowercase letters and digits (research R7) |
| B9 | out of scope | | The verdict of round 1 named the wrong round | analysis.md | sonnet | fix (mechanical) |

Verdict: pass. No in-scope blocker or high finding.

Follow-ups from review: T018 (needs decision, B7).
