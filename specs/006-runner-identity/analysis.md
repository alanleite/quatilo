# Analysis: Runner identity and cleanup at start

`/speckit.analyze` on 2026-12-08, with the two-model artifact review of the `quatilo-review` skill. Reviewers resolved by `bun .opencode/pstack/resolve-model.ts code-reviewer`: `openai/gpt-6.1-sol` and `claude-agent/sonnet`.

## Review round 1: artifact review of specs/006-runner-identity at 139c348

| Reviewer | Model | Session | Dispatched | Started | Finished | Findings |
| -------- | ----- | ------- | ---------- | ------- | -------- | -------- |
| A | openai/gpt-6.1-sol | ses_dace1e066ffeR4XTVgcbLIqJiM | 2026-12-08T00:46:41Z | 2026-12-08T00:46:55Z | 2026-12-08T00:47:26Z | 2 |
| B | claude-agent/sonnet | ses_dace1ba8dffenRhn5NCiSKAtY4 | 2026-12-08T00:46:41Z | 2026-12-08T00:47:04Z | 2026-12-08T00:48:20Z | 7 |

| ID | Scope | Severity | Finding | Location | Found by | Decision |
| -- | ----- | -------- | ------- | -------- | -------- | -------- |
| R1-1 | in scope | blocker | A lock in the per-user or per-environment temporary folder lets two processes sharing one Docker both hold a name, so one's cleanup can remove the other's live container | research.md R2 | A, B (low) | fix: fixed `/tmp`; a link or another user's file is `failed` |
| R1-2 | in scope | high | The proof of two Runners used two adapters, not two `serve` processes, so `main.ts` was untested | tasks.md T012 | A, B (medium) | fix: T012a, two `serve` processes on `request-invalid` items |
| R1-3 | in scope | medium | Nothing applies `claimed_by` to the staging database | tasks.md T004 | B | fix: upgrade step and order in data-model.md, in the pull request (T034) |
| R1-4 | in scope | medium | The docs tasks missed the unique-name rule and the manual removals | tasks.md T025 | B | fix: added to T025 |
| R1-5 | in scope | medium | A failed listing of containers or folders was untested | tasks.md T018 | B | fix: added to T018 and research R6 |
| R1-6 | in scope | low | The hostname edge case was looser than FR-002 | spec.md, contracts/cli.md | B | fix: reworded |
| R1-7 | in scope | low | Existing assertions of the actor `runner` were not in a task; whether the schema allows `runner/<name>` was not stated | tasks.md T009, plan.md | B | fix: T009 and plan.md (the envelope's `actor.id` is any non-empty string) |

Verdict: fix and run round 2. The fixes align the plan and tasks with what the spec already requires (FR-004, FR-010, SC-001, FR-011), so they are mechanical corrections.

## Review round 2: artifact review of specs/006-runner-identity at a54a6db

| Reviewer | Model | Session | Dispatched | Started | Finished | Findings |
| -------- | ----- | ------- | ---------- | ------- | -------- | -------- |
| A | openai/gpt-6.1-sol | ses_dacdf91a1ffeUMZ7S7UieaFbxd | 2026-12-08T00:49:11Z | 2026-12-08T00:49:26Z | 2026-12-08T00:50:10Z | 2 |
| B | claude-agent/sonnet | ses_dacdf6bc3ffetkV3JopF5P3kaY | 2026-12-08T00:49:11Z | 2026-12-08T00:49:35Z | 2026-12-08T00:50:43Z | 7 |

| ID | Scope | Severity | Finding | Location | Found by | Decision |
| -- | ----- | -------- | ------- | -------- | -------- | -------- |
| R2-1 | in scope | medium | FR-010 promised every folder, but a folder killed before its marker stays | spec.md FR-010 | A | fix: FR-010 qualified; T018 covers it |
| R2-2 | in scope | medium | The SIGKILL test's "no model call" depended on timing | tasks.md T022 | A | fix: an empty credentials folder makes any request unpaid |
| R2-3 | in scope | medium | SC-001 said "some failing" while its test fails all 20 with `request-invalid` | spec.md SC-001 | B | fix: SC-001 reworded; SC-002 covers the other endings |
| R2-4 | in scope | medium | T022 did not shorten the lease it waits for | tasks.md T022 | B | fix: short `leaseSeconds` and `renewSeconds` |
| R2-5 | in scope | low | Whether `name: ""` falls back to the hostname was unstated | tasks.md T002, T003 | B | fix: only an absent name falls back |
| R2-6 | in scope | low | The `failed` name lock was not tested at the process | tasks.md T022 | B | fix: a link as lock file exits 2 |
| R2-7 | in scope | low | `run-step` with an invalid name had no process test | tasks.md T024 | B | fix: added |
| R2-8 | in scope | low | US3 scenario 2 gave the wrong reason | spec.md | B | fix: reworded |
| R2-9 | in scope | low | FR-008 said MUST where the queue may not know the holder | spec.md FR-008 | B | fix: "whenever the queue recorded it" |
| R2-10 | out of scope | | A hostname-derived name can change | research.md R1 | B | needs decision: T035 |
| R2-11 | out of scope | | A supervisor restarting `serve` during shutdown may loop on exit 2 | research.md R2 | B | needs decision: T036 |
| R2-12 | out of scope | | A folder without `runner.json` is never cleaned | research.md R5 | B | needs decision: T037 |

Verdict: pass.

Follow-ups from review: T035, T036 and T037, needs decision.

## Code review round 1: code review of the branch diff from f5853d7 at 8663f3f

After `/speckit.converge` reported converged and the full `bun run check` passed (exit 0, 1465 tests, 44 paid requests counted).

| Reviewer | Model | Session | Dispatched | Started | Finished | Findings |
| -------- | ----- | ------- | ---------- | ------- | -------- | -------- |
| A | openai/gpt-6.1-sol | ses_daccd7aceffezoHfHQ9oIJNN1b | 2026-12-08T01:08:50Z | 2026-12-08T01:09:19Z | 2026-12-08T01:10:49Z | 1 |
| B | claude-agent/sonnet | ses_daccd35adffe39EQK4V3XXDPsI | 2026-12-08T01:08:50Z | 2026-12-08T01:09:29Z | 2026-12-08T01:10:36Z | 4 |

| ID | Scope | Severity | Finding | Location | Found by | Decision |
| -- | ----- | -------- | ------- | -------- | -------- | -------- |
| C1-1 | in scope | | The name pattern's `$` would accept a trailing line terminator | apps/runner/src/domain/identity.ts | A | rejected: in JavaScript `$` without the `m` flag matches only at the end of input; `bun -e` printed `false` for `"runner-a\n"`, `"runner-a\r"` and 63 letters plus `\n`. Those cases are now in `identity.test.ts` |
| C1-2 | in scope | medium | Cleanup deleted the run folder of a container it could not remove or prove gone, which may still write in it | apps/runner/src/app/clean-up.ts | B | fix: such folders, and every folder when the containers cannot be listed, are kept and reported; tests in `test/app/clean-up.test.ts`; the page says so |
| C1-3 | in scope | low | The refusal for a `failed` name lock named only a link or another user's file | apps/runner/src/main.ts | B | fix: "a writable file of this user, not a link" |
| C1-4 | in scope | low | The link check before SQLite opens the lock is not atomic | apps/runner/src/adapters/file-name-locks.ts | B | fix: stated in Build status's known gaps |
| C1-5 | in scope | low | Build status did not say a kept database needs `claimed_by` before a Runner with identity starts | docs/status/build.md | B | fix: added to the known gaps |
| C1-6 | out of scope | | A per-user lock folder or an ownership check of `/tmp` | apps/runner/src/main.ts | B | needs decision: T039 |
| C1-7 | out of scope | | Retrying a container removal once | apps/runner/src/app/clean-up.ts | B | needs decision: T038 |

Verdict: pass.

Follow-ups from review: T038 and T039, needs decision.
