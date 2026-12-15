# Artifact review

## Review round 1: artifact review of spec 094

Scope: `specs/094-cli-init/spec.md`, `plan.md` and `tasks.md`. Times are UTC,
2026-12-15.

| Reviewer | Model | Session | Dispatched | Started | Finished | Findings |
| --- | --- | --- | --- | --- | --- | --- |
| GPT | `openai/gpt-6.1-sol` | `ses_d86b13576ffeog72jRE7XayvTq` | 10:45:28 | 10:45:39 | 10:45:59 | 2 |
| Claude | `claude-agent/sonnet` | `ses_d86b119eeffeodNHe4e1010uCu` | 10:45:28 | 10:45:45 | 10:46:23 | 14 and 2 out of scope |

| ID | Scope | Severity | Finding | Location | Found by | Decision |
| --- | --- | --- | --- | --- | --- | --- |
| A1 | In scope | Blocker | Clarifications answered without a person | `spec.md` | GPT | Rejected: the coordinating session's briefing, from the maintainer's decisions, requires delegated mode with each question taking its recommended answer under Clarifications. The rule change is listed in the pull request. |
| A2 | In scope | High | `minPeople: 1` lets one product person approve alone | `spec.md`, `plan.md` | Claude | Rejected: `apps/studio/src/domain/rule.ts:40-41` requires every listed role from the counted people. Clarification and plan now say so, and T006 tests one and two people. |
| A3 | In scope | Medium | Password lost when startup fails after the account exists | `plan.md` | GPT, Claude | Fix: report it as soon as the account exists. |
| A4 | In scope | Medium | One-person coverage stated for every step but tested for three | `spec.md` FR-005, `tasks.md` | Claude | Fix: FR-005 covers every rule and restart; T006 tests the rules. |
| A5 | In scope | Medium | `install` path assumed | `plan.md` | Claude | Fix: the plan names `install` running `up` with `startManaged` (`apps/cli/src/main.ts:510`); T005 tests both. |
| A6 | Out of scope | | No local account when a company plugin replaces sign-in | `spec.md` FR-006 | Claude | Needs decision: T009. Only local accounts exist. |
| A7 | In scope | Medium | Existing empty credentials folder not made private | `spec.md`, `plan.md` | Claude | Fix: `init` makes it owner-only; tested. |
| A8 | In scope | Medium | README names default and fallback providers only | `spec.md`, `plan.md` | Claude | Fix: the README also says every other provider a step or agent names needs its file; the scenario names the models, not fixed names. |
| A9 | In scope | Medium | Modes and binary files in the template | `plan.md` | Claude | Fix: the plan states the example holds only text files with no executable bit and reading refuses other content. |
| A10 | In scope | Medium | Tests miss invariants and edge cases | `spec.md` SC-002, `plan.md`, `tasks.md` | Claude | Fix: password in no file or environment, username derivation, member choice and exit codes added. |
| A11 | In scope | Low | Partial write and a non-folder path undefined | `spec.md`, `plan.md` | Claude | Fix: stops at the existing file, naming it; a non-folder path is refused. |
| A12 | In scope | Low | Folder defaults with one flag ambiguous | `spec.md` | Claude | Fix: each given flag wins and the other defaults. |
| A13 | In scope | Low | Spec names implementation choices | `spec.md` | Claude | Fix: clarification and SC-003 rephrased; PostgreSQL is a recorded decision. |
| A14 | In scope | Low | CLI contract and the term "first account" | `plan.md` | Claude | Rejected: the briefing forbids modifying existing specs, so the docs pages carry the commands (stated in the plan); a first account is an ordinary account, no new term. |
| A15 | In scope | Low | Generated password strength unstated | `plan.md` | Claude | Fix: 32 hexadecimal characters from the randomness port, inside Studio's rule. |
| A16 | Out of scope | | Print the password only on a terminal | `plan.md` | Claude | Needs decision: T010. |
| A17 | Out of scope | | Generated name and email need editing | `spec.md` | Claude | Already an assumption: the person edits them. |

Verdict: pass with artifact corrections. Follow-ups from review: T009, T010
(needs decision).
