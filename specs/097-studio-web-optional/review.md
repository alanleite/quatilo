# Code review

## Review round 1: code review of spec 097

Scope: branch changes from `9577c17c53134288030411bc4c0d8d877b1fd33d`.
Deployment context and exclusions are in [the spec](spec.md). Times are UTC,
2026-12-15.

| Reviewer | Model | Session | Dispatched | Started | Finished | Findings |
| --- | --- | --- | --- | --- | --- | --- |
| GPT | `openai/gpt-6.1-sol` | `ses_d869755b9ffexyvny2WCtqOKlg` | 11:13:30 | 11:13:54 | 11:14:51 | Two medium |
| Claude | `claude-agent/sonnet` | `ses_d86972b58ffeK5Haxq6JQMWb0a` | 11:13:30 | 11:14:05 | 11:14:46 | Two low, two out of scope |

| ID | Scope | Severity | Finding | Location | Found by | Decision |
| --- | --- | --- | --- | --- | --- | --- |
| C1 | In scope | Medium | `--no-studio-web` still refused a web port equal to Studio's or PostgreSQL's | `apps/cli/src/domain/command.ts` | GPT | Fix: the collision check applies only when the web app is on; `configure --studio-web on` still refuses it. Parser test added. |
| C2 | In scope | Medium | Turning off a pre-feature installation whose web arguments cannot be read guessed the default address and could keep its health check | `apps/cli/src/app/configure-service.ts` | GPT, Claude | Fix: refuse with exit 2 before any change when the address cannot be read; the fallback test now asserts the refusal and that a readable address drops the health check. Spec and plan aligned. |
| C3 | In scope | Low | FR-009 promised a pure function for the validated services, which reuse the recorded list | `spec.md` FR-009 | Claude | Fix (mechanical): FR-009 states validation derives from the recorded list itself, as the plan says. |
| C4 | Out of scope | | An option value starting with `--` before `--no-studio-web` is misreported | `apps/cli/src/domain/command.ts` | Claude | Rejected: the parser already refuses any option value that starts with `--` ("needs a value"), so the report is the same. |
| C5 | Out of scope | | `on` does not reserve the Runner's or previews' ports | `apps/cli/src/app/configure-service.ts` | Claude | Rejected: the Runner's control is a Unix socket, preview ports are chosen per session, and the busy-port check refuses any port already listening. |

Verdict: pass. Follow-ups from review: none.

## Review round 2: code review after the rebase on main

Scope: branch changes from `71d7b73de55c8573e06b17d7c6f450a09afcfa63`, after
the rebase on PR #136 (single binary), #140 (`doctor`), #145 (the dashboard's
read-only role) and later merges, with the dashboard always installed by
Alan's decision. Times are UTC, 2026-12-15.

| Reviewer | Model | Session | Dispatched | Started | Finished | Findings |
| --- | --- | --- | --- | --- | --- | --- |
| GPT | `openai/gpt-6.1-sol` | `ses_d85e2c313ffeh8pXEeb68AskG6` | 14:30:52 | 14:31:08 | 14:32:04 | One low |
| Claude | `claude-agent/sonnet` | `ses_d85e29627ffe2oQtzu3v6GY0VE` | 14:30:52 | 14:31:20 | 14:33:30 | Three low, two out of scope |

| ID | Scope | Severity | Finding | Location | Found by | Decision |
| --- | --- | --- | --- | --- | --- | --- |
| C6 | In scope | Low | Service counts in the scenarios and SC-001 ignore the always-installed dashboard | `spec.md` | GPT | Fix: four services without the web app, five with it. |
| C7 | In scope | Low | User Story 3 scenario 5 (a web unit stopped and disabled by hand) had no test | `apps/cli/test/integration/installed-release.test.ts` | Claude | Fix: the real flow stops and disables the unit by hand before the first `configure --studio-web off`. |
| C8 | In scope | Low | A failed registration that leaves its definition file does not say to remove it | `apps/cli/src/main.ts` | Claude | Fix: the message names the file when it exists. |
| C9 | In scope | Low | Uneven header comment | `apps/cli/src/app/up.ts` | Claude | Fix: rewrapped. |
| C10 | Out of scope | | systemd removal path comes from the unit name, not a recorded definition | `apps/cli/src/adapters/register-services.ts` | Claude | Rejected: the path is the installation's own unit directory and name, and `installation.json` is private to its owner. |
| C11 | Out of scope | | Option value starting with `--` next to `--no-studio-web` | `apps/cli/src/domain/command.ts` | Claude | Rejected, as C4: such a value is already refused. |

Verdict: pass. Follow-ups from review: none.
