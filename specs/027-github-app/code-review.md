# Code review

Scope: diff from `4d2c8068ab2a655be96bb200846872e922087783`, including the working tree, against [spec.md](spec.md), [plan.md](plan.md) and [tasks.md](tasks.md). The review excludes staging, GitHub Checks, review-policy changes and multiple installations per component.

## Round 1

| Reviewer | Model | Session | Dispatched | Started | Finished |
| -------- | ----- | ------- | ---------- | ------- | -------- |
| Sol | `openai/gpt-6.1-sol` | `ses_da45d1e3cffeJv4ZBZkrllG5kP` | 16:28:00 UTC | 16:28:53 | 16:30:38 |
| Sonnet | `claude-agent/sonnet` | `ses_da45d1e32ffeYK4iBtfvrHHjVy` | 16:28:00 UTC | 16:28:52 | 16:28:52 |

| Scope | Severity | Finding | Found by | Decision |
| ----- | -------- | ------- | -------- | -------- |
| In scope | High | Runner Git failure paths lacked tests for redaction, invalidation and replay | Sol, Sonnet | Fixed with ls-remote, fetch and push failure tests and PR failure tests |
| In scope | Medium | Cached Orchestrator tokens stopped working when the key became unreadable before refresh | Sol | Fixed: key is checked at signing, with a cache and refresh test |
| In scope | Medium | App Git access errors did not identify the repository or suggest checking access | Sonnet | Fixed using secret-free repository and connectivity diagnostics |
| In scope | Low | PAT errors and Git redirects lost previous behavior | Sonnet | Restored token-file diagnostics and confined Git redirect refusal to App mode |
| In scope | Low | Session sentinel, CLI file diagnostic, import order and T008 path were inaccurate | Sonnet | Fixed |
| In scope | Low | An invalidation during a refresh fails its waiters | Sonnet | Rejected: a potentially invalidated token must not be returned; next operations refresh |
| Out of scope | — | Key mode enforcement, added hardening and backoff | Sonnet | Existing T022–T024 |

The high finding required a new full check and the one extra round. After #57 raised the paid-request ceiling, the full check passed with 2,916 tests, 0 failures, 57 counted paid requests, two runs uncounted and 231.6 seconds.

## Round 2

| Reviewer | Model | Session | Dispatched | Started | Finished |
| -------- | ----- | ------- | ---------- | ------- | -------- |
| Sol | `openai/gpt-6.1-sol` | `ses_da4483c9cffeotZmzAc62gCpIR` | 16:50:58 UTC | 16:51:41 | 16:53:02 |
| Sonnet | `claude-agent/sonnet` | `ses_da4483c96ffej0drObuO6XKjtK` | 16:50:58 UTC | 16:51:41 | 16:52:28 |

| Scope | Severity | Finding | Found by | Decision |
| ----- | -------- | ------- | -------- | -------- |
| In scope | Medium | A caller arriving after invalidation joins an obsolete refresh | Sonnet | Fixed: a new caller starts a new refresh; obsolete waiters fail safely |
| In scope | Medium | Any Git failure invalidated the App token | Sonnet | Fixed: invalidate only on an authentication-related diagnostic |
| In scope | Medium | PAT-mode GitHub diagnostics no longer include the server's message | Sonnet | Rejected: untrusted response text can echo a secret into facts or logs; status remains available |
| In scope | Low | App empty-credential message and CLI test guidance were inaccurate | Sonnet | Fixed |
| In scope | Low | Status overstated token exposure in App mode | Sol | Fixed |
| In scope | Low | Strict union errors for misspelled App configuration could be clearer | Sonnet | Rejected: no example showing the current diagnostic fails to identify the problem was provided |
| In scope | Low | Two `.env` parsers could differ | Sonnet | Rejected: both parsed algorithms were read and apply the same line, quote and duplicate rules; no differing input was identified |
| Out of scope | — | A late 401 may invalidate a newer token | Sonnet | T025, because token-aware invalidation changes a port |
| Out of scope | — | Response size limit and key permission hardening | Sonnet | T026 and T022 |

Sonnet reported reading the full diff and feature spec and tasks, but not all of the listed context files. Verdict: pass with the targeted corrections above and follow-ups T022–T026. No further review round.
