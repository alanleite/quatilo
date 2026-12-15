# Artifact review

## Review round 1: artifact review of spec 085

| Reviewer | Model | Session | Dispatched (UTC) | Started (UTC) | Finished (UTC) | Findings |
| --- | --- | --- | --- | --- | --- | --- |
| GPT | `openai/gpt-6.1-sol` | `ses_d874915f1ffeZDIpsu4n5K29gF` | 07:59:24 | 07:59:45 | 08:00:07 | None |
| Claude | `claude-agent/sonnet` | `ses_d874915edffeLM1c4vaDJrOlMM` | 07:59:24 | 07:59:46 | 07:59:46 (reported) | 10 |

| ID | Scope | Severity | Finding | Location | Found by | Decision |
| --- | --- | --- | --- | --- | --- | --- |
| A1 | In scope | Medium | Install argument path and tests unclear | `plan.md`, `tasks.md` | Claude | Specify shared validation before effects and install tests. |
| A2 | In scope | Medium | Preview preservation under other operations unstated in validation | `tasks.md` | Claude | Test credential-mode configure and upgrade preservation. |
| A3 | In scope | Medium | Valid address scope unclear | `spec.md`, `plan.md` | Claude | Cite the Runner's RFC 1918 constraint. Interface ownership is required for Docker binding, not checked by the parser. |
| A4 | In scope | Medium | Predecessor selection may occur before the queue | `plan.md` | Claude | Select and prove after entering the queue. |
| A5 | In scope | Medium | Missing and older predecessors unspecified | `plan.md` | Claude | Fail closed with no predecessor; use the documented candidate bootstrap path. |
| A6 | In scope | Medium | Hosted user manager and image prerequisites unstated | `plan.md`, `tasks.md` | Claude | List systemd, Docker and pinned image prerequisites. |
| A7 | In scope | Medium | Publication gate wiring lacks validation | `plan.md`, `tasks.md` | Claude | Verify the negative proof and same-job step dependency. |
| A8 | In scope | Low | Platform wording inconsistent | `tasks.md` | Claude | Specify Linux x64 in CI, retain native integration. |
| A9 | In scope | Low | Cleanup misplaced | `spec.md` | Claude | Move into Incident Cleanup. The task authorized empty-draft deletion; record the observed IDs in the PR. |
| A10 | In scope | Low | An initially stale listing is ambiguous on create | `plan.md` | Claude | Keep duplicate matches refused, require unique release identity for writes, and never retry an unknown create blindly. |

Verdict: pass with artifact corrections. Follow-ups from review: none.
