# Code review

## Review round 1: code review of spec 094

Scope: branch changes from `f88886ad6685c93761404be14ba9ac02a55d7fd3`
through the working tree. Deployment context and exclusions are in
[the spec](spec.md). Times are UTC, 2026-12-15.

| Reviewer | Model | Session | Dispatched | Started | Finished | Findings |
| --- | --- | --- | --- | --- | --- | --- |
| GPT | `openai/gpt-6.1-sol` | `ses_d869cee46ffesAPBRXHW3WUBAw` | 11:07:30 | 11:07:47 | 11:08:33 | 2 |
| Claude | `claude-agent/sonnet` | `ses_d869cbc76ffeQoVm0LxMetqC7z` | 11:07:30 | 11:08:01 | 11:09:25 | 3 and 1 out of scope |

| ID | Scope | Severity | Finding | Location | Found by | Decision |
| --- | --- | --- | --- | --- | --- | --- |
| C1 | In scope | High | A username such as `true`, `null` or `1000` is written unquoted, so the team's username is not a string | `apps/cli/src/domain/init.ts` | GPT, Claude | Fix: name and username quoted; tests parse the team for seven such names and fail without the quoting. |
| C2 | In scope | Medium | A teams folder that cannot be read throws before the protected block, aborting `up` with PostgreSQL left running | `apps/cli/src/app/up.ts` | GPT | Fix: reading the teams is caught; no account, the reason, and Quatilo starts and stops cleanly (tests for the folder and a file). |
| C3 | In scope | Low | An unreadable team file reported as "no member" | `apps/cli/src/app/up.ts` | Claude | Fix: merged with C2; the reason says the teams cannot be read. |
| C4 | In scope | Low | The account hint breaks on a data path with a space | `apps/cli/src/main.ts` | Claude | Fix: a path with other than plain characters is quoted. `install` already requires plain paths. |
| C5 | Out of scope | | Owner-only workspace files and session containers of another user | `apps/cli/src/adapters/files.ts` | Claude | Rejected: session containers run as the engineer's user and group (Build status, Runner); a compiled `init` workspace validated in all three components. |

Verdict: fix and run round 2.

## Review round 2: code review of spec 094

Scope: branch changes from `f88886ad6685c93761404be14ba9ac02a55d7fd3`
through commit `b855160c`, with the round 1 fixes. New reviewer sessions.

| Reviewer | Model | Session | Dispatched | Started | Finished | Findings |
| --- | --- | --- | --- | --- | --- | --- |
| GPT | `openai/gpt-6.1-sol` | `ses_d869aca62ffeytdV3gun1Q8Bxl` | 11:09:51 | 11:10:08 | 11:11:07 | 2 |
| Claude | `claude-agent/sonnet` | `ses_d869a97a2ffe4P21DCRL4mzwAW` | 11:09:51 | 11:10:21 | 11:10:21 (reported) | 2 and 2 out of scope |

| ID | Scope | Severity | Finding | Location | Found by | Decision |
| --- | --- | --- | --- | --- | --- | --- |
| C6 | In scope | Medium | Studio checks the team before whether an account exists, so an installation with accounts and a team Studio refuses hears on each `up` that the first account "could not be created" | `apps/cli/src/app/up.ts`, `apps/studio/src/app/accounts.ts` | Claude | Fix: the message now says Studio refused it, as Studio's own line explains, and to create one only if none exists. Answering "accounts exist" ahead of the team check needs a new Authentication operation: follow-up T011. |
| C7 | In scope | Low | `init` into a path whose parent is a file throws | `apps/cli/src/app/init.ts` | Claude | Fix: refused and named; tested. |
| C8 | In scope | Low | The hint's quoting still lets a shell expand `$` and backticks | `apps/cli/src/main.ts` | GPT | Fix: single-quoted, moved to the domain as `shellWord`; a test reads five such paths back through `sh`. |
| C9 | In scope | Low | The no-member hint omits the installation's `--data` | `apps/cli/src/app/up.ts` | GPT | Fix: it uses the same hint as the other paths. |
| C10 | Out of scope | | `up` starts a Studio process to ask about the first account even when accounts exist | `apps/cli/src/app/up.ts` | Claude | Rejected: Studio owns the decision by design (plan); one short process per start. |

Verdict: pass. Follow-ups from review: T011 (needs decision), with T009 and
T010 from the artifact review.
