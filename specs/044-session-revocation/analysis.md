# Review of session revocation

## Code review round 1

| Reviewer | Session | Dispatched | Started | Finished |
| -------- | ------- | ---------- | ------- | -------- |
| openai/gpt-6.1-sol | ses_d958ddb73ffe1Ka0qUYEGYiNwu | 13:29:31Z | 13:29:57Z | 13:30:13Z |
| claude-agent/sonnet | ses_d958ddb67ffe5ZudQcpAIrY7Mz | 13:29:31Z | 13:29:58Z | 13:30:35Z |

| Finding | Scope | Severity | Decision |
| ------- | ----- | -------- | -------- |
| Expired local sessions can leave the web app signed in after a stream closes | In scope | High | Fixed in `session.ts`; regression test covers both streams |
| The batch test only runs in integration | In scope | Medium | Rejected: fast tests cannot import adapters under `docs/architecture/code.md`; the full integration suite is explicitly required for this delivery |
| Mutation evidence was not recorded | In scope | Low | Recorded in `quickstart.md` |
| Disconnect test does not observe server resource release | In scope | Low | Renamed to state what it proves; the server loop checks the abort signal |
| Sign-out error can persist after the session ends | In scope | Low | Clear the error when the guard signs out |
| Sign-out alert has no page-level test | In scope | Low | The session helper's failure behavior is tested; the React alert itself is not exercised by a page-level interaction test |
| Spec header says Draft | In scope | Low | Retained: the change has not yet been approved or merged |
| Immediate in-process closure | Out of scope | | T009, optional optimization |
| Per-stream lookup cost and check-to-enqueue window | Out of scope | | Both explicitly accepted in `research.md` |

Verdict: fixed high finding; run a second code review round.

## Code review round 2

| Reviewer | Session | Dispatched | Started | Finished |
| -------- | ------- | ---------- | ------- | -------- |
| openai/gpt-6.1-sol | ses_d958a22b0ffeuB0EoKSPDg8q4t | 13:33:32Z | 13:34:01Z | 13:34:25Z |
| claude-agent/sonnet | ses_d958a22aeffeYimCQmamkx83o6 | 13:33:32Z | 13:34:00Z | Not recorded |

Neither reviewer found an in-scope defect. The second reviewer did not record
its finish time. Its out-of-scope suggestions are T011 and T012.

Verdict: pass.
