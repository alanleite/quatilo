# Artifact review

## Review round 1: artifact review of spec 093

Times are UTC, 2026-12-15.

| Reviewer | Model | Session | Dispatched | Started | Finished | Findings |
| --- | --- | --- | --- | --- | --- | --- |
| GPT | `openai/gpt-6.1-sol` | `ses_d86b150f1ffeIsLvAJ97pn3FTc` | 10:45:20 | 10:45:33 | 10:45:54 | 3 |
| Claude | `claude-agent/sonnet` | `ses_d86b1336effeXyaP0iLaZYfYSu` | 10:45:20 | 10:45:38 | 10:45:38 (reported) | 5 and 2 out of scope |

| ID | Scope | Severity | Finding | Location | Found by | Decision |
| --- | --- | --- | --- | --- | --- | --- |
| A1 | In scope | High | Install's ordering (no folder, no service on an image failure) is not tested at the install level | `tasks.md` T004 | GPT | Fix: the disposable bundle test runs the real `install` with a silent Docker and a failing download and checks exit 2 and no folder; spec Acceptance and T004 say so. |
| A2 | In scope | Medium | Status "Implemented" while every task is open | `spec.md:5` | GPT, Claude | Fix: Draft until converge. |
| A3 | In scope | Medium | Absent validator programs handled in the plan only | `plan.md`, `spec.md` scenario 4 | Claude | Fix: scenario 4 states the warning; T003 tests it. |
| A4 | In scope | Medium | Validator output could carry credential content | `spec.md` scenario 4 | Claude | Rejected as a defect: the validators receive only the workspace, never the credentials folder; the spec now says so. |
| A5 | In scope | Medium | An explicit credentials mapping could be hidden by a provider-named file | `spec.md` scenario 4 | GPT | Fix: the named file when `opencode.json` names one, otherwise the provider's name; T002 tests both. |
| A6 | In scope | Low | How a busy port counts as the installation's is unstated | `spec.md` scenario 2 | Claude | Fix: a port recorded in the installation's state counts as its own; doctor does not ask which process holds it. T003 tests a busy port not recorded. |
| A7 | In scope | Low | One of `--workspace` and `--credentials` alone, and flags with an installation, unspecified | `spec.md` scenario 4 | Claude | Fix: refused with exit 2; flags win over the installation's folders. |
| A8 | Out of scope | | No timeout or size limit on the image download | `spec.md` scenario 1 | Claude | Needs decision: T007. |
| A9 | Out of scope | | Linux linger read from systemd's folders, unproven off this Mac | `plan.md` | Claude | Already labeled unproven in the plan; reported in the pull request. |

Verdict: fix and run round 2 (A1 was high; it and the others are fixed in the
artifacts before any code). Follow-ups from review: T007 (needs decision,
`spec.md`, Claude).

## Review round 2: artifact review of spec 093

| Reviewer | Model | Session | Dispatched | Started | Finished | Findings |
| --- | --- | --- | --- | --- | --- | --- |
| GPT | `openai/gpt-6.1-sol` | `ses_d86ae5077ffebs0ZvrzoKbJ83v` | 10:48:37 | 10:48:48 | 10:49:09 | None |
| Claude | `claude-agent/sonnet` | `ses_d86ae3235ffewYX3faAnvHNi1J` | 10:48:37 | 10:48:55 | 10:49:36 | 8 and 2 out of scope |

| ID | Scope | Severity | Finding | Location | Found by | Decision |
| --- | --- | --- | --- | --- | --- | --- |
| B1 | In scope | Medium | What "present" means for the image is unstated | `spec.md` scenario 2 | Claude | Fix: Docker finds the pinned reference with its digest, as the Runner asks for it. A tag-only copy does not satisfy the Runner either, so no extra case. |
| B2 | In scope | Medium | Validator output could quote the workspace `.env` | `spec.md` scenario 4 | Claude | Rejected as a new exposure: doctor prints the same validator lines `install` and `upgrade` already print; the spec now says so. |
| B3 | In scope | Medium | Where a port is tested is unstated | `spec.md` scenario 2 | Claude | Fix: bound on `--web-host` for the web app, loopback for the others. |
| B4 | In scope | Medium | An existing folder could be refused only after a long download | `spec.md` scenario 5, `plan.md` | Claude | Fix: `install` refuses an existing folder before the image step; the disposable bundle test shows the order. |
| B5 | In scope | Low | "the Runner" lends validation, contradicting the Clarifications | `spec.md` intro | Claude | Fix: Studio, the Orchestrator and the Studio web app. |
| B6 | In scope | Low | Unreadable models and escaping credential names unspecified | `spec.md` scenario 4 | Claude | Fix: a non-plain name under the mount is a problem; unreadable files give a warning and the workspace lines say why. |
| B7 | In scope | Low | The Docker Desktop setting is not labeled unproven | `plan.md` | Claude | Fix: labeled unproven unless run on a machine with Docker Desktop. |
| B8 | In scope | Low | `--pull` with Docker missing or silent unspecified | `spec.md` scenario 2 | Claude | Fix: the image line is a problem. |
| B9 | Out of scope | | The disk threshold ignores the image's size | `spec.md` Clarifications | Claude | Docker's own storage is out of scope; no follow-up beyond the spec's exclusion. |
| B10 | Out of scope | | Download limit | `tasks.md` T007 | Claude | Already T007. |

Verdict: pass. Follow-ups from review: T007 (needs decision, `spec.md`, Claude).
