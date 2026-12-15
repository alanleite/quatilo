# Analysis: artifact review of spec 012

## Review round 1: artifact review of specs/012-round-speed

| Reviewer | Model | Session | Dispatched | Started | Finished | Findings |
| -------- | ----- | ------- | ---------- | ------- | -------- | -------- |
| 1 | openai/gpt-6.1-sol | ses_da887f30bffeGFWYjAzt35hX76 | 2026-12-08T21:03:23Z | 2026-12-08T21:03:38Z | 2026-12-08T21:04:21Z | 2 |
| 2 | claude-agent/sonnet | ses_da887d22dffexPnqzUIT9AJBVZ | 2026-12-08T21:03:23Z | 2026-12-08T21:03:45Z | 2026-12-08T21:05:30Z | 8 |

| ID | Scope | Severity | Finding | Location | Found by | Decision |
| -- | ----- | -------- | ------- | -------- | -------- | -------- |
| A1 | in scope | medium | Status said implemented while every task was open | spec.md:7 | sol, sonnet | Fixed: "In progress" |
| A2 | in scope | medium | "the work item's `input` unchanged" was ambiguous | spec.md FR-003 | sonnet | Fixed: the instructions' JSON is the same object as `input` |
| A3 | in scope | medium | Staging needs the two new columns before Studio is updated; no task said so | plan.md, tasks.md T015 | sonnet | Fixed: the statements and their order go in the PR; staging is outside the repository |
| A4 | in scope | medium | Where the attempt limit 3 comes from was not named | spec.md FR-006, plan.md | sonnet | Fixed: `roundAttempts` |
| A5 | in scope | medium | The adapter's 200 ms stability had no test | tasks.md T009 | sol | Not fixed: a timing assertion against a real OpenCode server would not be deterministic; the agent-session contract runs `ready` on the real image, recorded in T009 |
| A6 | in scope | low | A link inside the workspace could reach a file outside | spec.md FR-002 | sonnet | Fixed: the folder adapter refuses it, with a test |
| A7 | in scope | low | A trailing newline of the text made the join ambiguous | spec.md FR-001 | sonnet | Fixed: `trimEnd`, then a blank line |
| A8 | in scope | low | "two model turns" as a success criterion is not deterministic | spec.md SC-002 | sonnet | Fixed: a measurement reported in the PR |
| A9 | in scope | low | Browser and Studio clocks may disagree | spec.md FR-007 | sonnet | Fixed: never below zero |
| A10 | out of scope | | A size limit on the round text | spec.md FR-002 | sonnet | Needs decision |
| A11 | out of scope | | Studio names the Runner's `/run/versions/` layout in the request | plan.md | sonnet | Needs decision: Studio already named it in its fixed text; the layout is the Runner's documented contract |

Verdict: pass

Follow-ups from review: T017, T018 (needs decision)

## Review round 1: code review of the branch (diff from 12f8afd)

The maintainer asked for one full `bun run check` only, after PR #42 merges; this round ran before it, on the fast checks, and the full check follows.

| Reviewer | Model | Session | Dispatched | Started | Finished | Findings |
| -------- | ----- | ------- | ---------- | ------- | -------- | -------- |
| 1 | openai/gpt-6.1-sol | ses_da87679aeffeFmjD3dNZiJ4Rjx | 2026-12-08T21:22:25Z | 2026-12-08T21:22:45Z | 2026-12-08T21:23:42Z | 2 |
| 2 | claude-agent/sonnet | ses_da8767362ffet8aT3uXerNRWgY | 2026-12-08T21:22:25Z | 2026-12-08T21:22:45Z | 2026-12-08T21:28:40Z | 2 |

| ID | Scope | Severity | Finding | Location | Found by | Decision |
| -- | ----- | -------- | ------- | -------- | -------- | -------- |
| C1 | in scope | medium | The paid count read only each printed round's last attempt | scripts/time-rounds.ts | sol | Fixed: every attempt's evidence in the run's database, uncounted when unreadable |
| C2 | in scope | medium | A start that timed out waited for the live process's standard error before stopping it | scripts/time-rounds.ts | sol | Fixed: the timeout throws at once and `finally` stops it |
| C3 | in scope | low | An import out of order | apps/studio/src/domain/view.ts | sonnet | Fixed |
| C4 | in scope | low | T006 and T007 unchecked though done | tasks.md | sonnet | Fixed |
| C5 | out of scope | | The round text is read on every decision, not only when a round starts | apps/studio/src/app/context.ts | sonnet | Needs decision |
| C6 | out of scope | | `ready` sleeps 200 ms inside each call, so a slow start asks less often than every 100 ms | apps/runner/src/adapters/opencode-session.ts | sonnet | Needs decision |
| C7 | out of scope | | No test that `run.validated` for a round no longer writing changes nothing | apps/studio/test/app/rounds.test.ts | sonnet | Needs decision |

Verdict: pass

Follow-ups from review: T019, T020, T021 (needs decision)
