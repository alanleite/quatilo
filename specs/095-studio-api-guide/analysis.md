# Artifact review

## Review round 1: artifact review of spec 095

Times are UTC, 2026-12-15.

| Reviewer | Model | Session | Dispatched | Started | Finished | Findings |
| --- | --- | --- | --- | --- | --- | --- |
| GPT | `openai/gpt-6.1-sol` | `ses_d86af2155ffeiPN9YNCV4yyjVT` | 10:47:43 | 10:47:55 | 10:48:20 | 1 medium |
| Claude | `claude-agent/sonnet` | `ses_d86af04b0ffehb67bJPqAmeJt1` | 10:47:43 | 10:48:01 | 10:49:06 | 5 medium, 5 low, 2 out of scope |

| ID | Scope | Severity | Finding | Location | Found by | Decision |
| --- | --- | --- | --- | --- | --- | --- |
| A1 | In scope | Medium | Spec 007's Markdown contract and the new document both claim the bodies | `plan.md`, `tasks.md` | GPT, Claude | Fix: `apps/studio/AGENTS.md` names the document as the contract; spec 007 stays untouched as history, because the briefing forbids editing existing specs (Assumptions). |
| A2 | In scope | Medium | OpenAPI as contract format is not in Decisions | `plan.md` | Claude | Fix: the maintainer decided it on 2026-12-15; the plan and T004 add the Decisions entry. |
| A3 | In scope | Medium | Spec chooses mechanisms (file format, router rewrite, harness) | `spec.md` | Claude | Fix: Clarifications and requirements state outcomes; mechanisms are in the plan. OpenAPI stays, named by the decision. |
| A4 | In scope | Medium | Router equivalence and rules only shown once by hand | `spec.md`, `plan.md`, `tasks.md` | Claude | Fix: committed matching-rule tests in `test/domain/api.test.ts`; the corpus comparison is one-time evidence in `research.md`. |
| A5 | In scope | Medium | Match precedence undefined | `plan.md` | Claude | Fix: first match, and a test proves no two entries overlap. |
| A6 | In scope | Low | Evidence claimed in past tense | `plan.md` | Claude | Fix: reworded. |
| A7 | In scope | Low | Per-route error lists unchecked | `spec.md` | Claude | Fix: FR-003 checks every status against the route's documented responses. |
| A8 | In scope | Low | Streams and files cannot be body-checked | `spec.md`, `plan.md` | Claude | Fix: status and content type only. |
| A9 | In scope | Low | `docs:check` and Build status gaps not named in tasks | `tasks.md` | Claude | Fix: named in T004 and T005. |
| A10 | In scope | Low | Download link may fail `docs:check` | `plan.md` | Claude | Fix: T004 confirms it. |
| A11 | Out of scope | | Delegated clarifications need the maintainer's confirmation | `spec.md` | Claude | Needs decision: listed in the pull request. |
| A12 | Out of scope | | A generic JSON Schema validator instead of a small checker | `plan.md` | Claude | Rejected: it would add a dependency; the checker is tested with planted failures. |

Verdict: pass with artifact corrections. Follow-ups from review: none written
to `tasks.md`; A11 is listed in the pull request.
