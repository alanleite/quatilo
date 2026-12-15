# Code review

## Review round 1: code review of spec 093

Scope: branch changes from `f88886ad6685c93761404be14ba9ac02a55d7fd3`.
Deployment context and exclusions are in [the spec](spec.md). Times are UTC,
2026-12-15.

| Reviewer | Model | Session | Dispatched | Started | Finished | Findings |
| --- | --- | --- | --- | --- | --- | --- |
| GPT | `openai/gpt-6.1-sol` | `ses_d86a462fdffefDsiSS2Bgo2yrj` | 10:59:21 | 10:59:39 | 11:00:19 | Two medium |
| Claude | `claude-agent/sonnet` | `ses_d86a434e5ffemsjjnjdoUDulAn` | 10:59:21 | 10:59:51 | 11:00:22 | One medium, one low and two out of scope |

| ID | Scope | Severity | Finding | Location | Found by | Decision |
| --- | --- | --- | --- | --- | --- | --- |
| C1 | In scope | Medium | Two services resolved to the same port (a flag against a default or an installation's port) both pass | `apps/cli/src/app/doctor.ts` | GPT | Fix: `portSharingChecks` reports a problem for each shared port; fast tests cover a default and an installation's port. |
| C2 | In scope | Medium | An `installation.json` that cannot be inspected, such as in a folder without search permission, counted as no installation | `apps/cli/src/main.ts` | GPT | Fix: the view moved to `readInstallationView` in the installation settings adapter; only `ENOENT` means none, any other error is invalid. An integration test covers none, invalid state, an unreadable folder and the recorded services. |
| C3 | In scope | Medium | The installation's web port was tested on its loopback health address, not where the web app binds | `apps/cli/src/main.ts` | Claude | Fix: an installation does not record the bind address, so without `--web-host` doctor binds on `0.0.0.0`, which any IPv4 listener on that port blocks; the spec and Distribution say so and a fast test checks the line. |
| C4 | In scope | Low | A port counted as the installation's when it matched any of its ports | `apps/cli/src/app/doctor.ts` | Claude | Fix: each service's port is compared with the port recorded for that service; fast test with `--port` set to the installation's web port. |
| C5 | Out of scope | | The 120 s validator timeout is fixed and untested | `apps/cli/src/adapters/processes.ts` | Claude | No follow-up: the same limit as the existing candidate validation. |
| C6 | Out of scope | | Docker Desktop's setting keys are not checked against a real Docker Desktop | `apps/cli/src/adapters/machine.ts` | Claude | Already labeled unproven in the plan, Build status and the pull request. |

Verdict: pass. No blocker or high findings. Follow-ups from review: none
new; T007 from the artifact review remains.
