# Artifact review

## Review round 1: artifact review of spec 097

| Reviewer | Model | Session | Dispatched (UTC) | Started (UTC) | Finished (UTC) | Findings |
| --- | --- | --- | --- | --- | --- | --- |
| GPT | `openai/gpt-6.1-sol` | `ses_d86a4eb77ffe351h9Tm1q4oDKG` | 10:58:51 | 10:59:04 | 10:59:27 | 3 |
| Claude | `claude-agent/sonnet` | `ses_d86a4cc68ffec4uFuK4ai8ytXe` | 10:58:51 | 10:59:11 | 11:00:12 | 7 |

| ID | Scope | Severity | Finding | Location | Found by | Decision |
| --- | --- | --- | --- | --- | --- | --- |
| A1 | In scope | High | Recommended clarification answers are treated as decided | `spec.md` | GPT | Rejected: the coordinator's briefing for this spec instructs delegated clarification with the recommended answers recorded under Clarifications, because the maintainer's decision of 15/12 settles the direction; each answer is listed in the PR for the maintainer. |
| A2 | In scope | Medium | New settings write and definition removal lack adapter tests | `tasks.md` T005 | GPT | Fix: integration tests of both adapters on temporary folders. Severity lowered from high: they are function dependencies of a use case, like `createRunnerConfiguration`, not ports with fakes, so `code.md`'s contract-suite rule does not apply. |
| A3 | In scope | Medium | No derivation named for the validated programs | `plan.md` | GPT | Fix: the plan states validation already takes the recorded `services`; T006 proves a failing web validator matters only when the web app is on. |
| A4 | In scope | Medium | `on` with a different address contradicts FR-006 | `spec.md` | Claude | Fix (mechanical, aligns with the Clarifications): FR-006, scenario 3, SC-004 and T004. |
| A5 | In scope | Medium | T004 omits cases the spec names | `tasks.md` | Claude | Fix: cases added. |
| A6 | In scope | Medium | Off may leave the unit enabled or loaded | `plan.md` | Claude | Fix: the plan states the supervisor's stop disables (systemd) or boots out and disables (launchd); T006 checks the manager no longer knows the unit. |
| A7 | In scope | Medium | Wildcard health and unreadable arguments unspecified | `plan.md`, `spec.md` | Claude | Fix: wildcard checked on loopback; unreadable arguments fall back to the defaults. |
| A8 | In scope | Medium | Upgrade preservation of the settings unstated | `plan.md` | Claude | Fix: upgrade never writes `installation.json`; T006 asserts it is unchanged. |
| A9 | In scope | Low | `--web-host` with `off` unspecified | `plan.md` | Claude | Fix: refused, FR-006. |
| A10 | In scope | Low | CLI contract in `specs/007` may become stale | `tasks.md` T007 | Claude | Partly rejected: existing files under `specs/` must not change (coordinator's instruction); the docs pages that state current behavior are updated. `docs/product` checked: no statement that the web app always runs. |
| A11 | Out of scope | | HM must upgrade once, starting the web app, before turning it off | `spec.md` | Claude | Needs decision; recorded in Assumptions and the PR description. |

Verdict: pass with artifact corrections. Follow-ups from review: none written
(A11 is a note for the operator, not a change).
