# Analysis: Studio web app parity with the Studio API

## Review round 1: artifact review of specs/070-studio-web-parity

| Reviewer | Model | Session | Dispatched | Started | Finished | Findings |
| -------- | ----- | ------- | ---------- | ------- | -------- | -------- |
| 1 | openai/gpt-6.1-sol | ses_d88a2ea48ffed3C3ay0aqNJ1B3 | 2026-12-15T01:41:49Z | 2026-12-15T01:42:00Z | 2026-12-15T01:42:22Z | 2 |
| 2 | claude-agent/sonnet | ses_d88a2ca79ffetXIUF0TXXXUPLy | 2026-12-15T01:41:49Z | 2026-12-15T01:42:09Z | 2026-12-15T01:43:20Z | 5 |

| ID | Scope | Severity | Finding | Location | Found by | Decision |
| -- | ----- | -------- | ------- | -------- | -------- | -------- |
| A1 | in scope | medium | "Changed since" recomputed on each read would change the cursor's query, so Load more would be refused and loop | contracts/web.md, spec.md Assumptions, plan.md Design 3 | both | fix: one instant per first page, reused for Load more; test in T009 |
| A2 | in scope | medium | Every `invalid-request` restarting from page 1 can loop on a malformed query | plan.md Design 3, spec.md Edge Cases | sonnet | fix: one restart; a refused first page shows the refusal |
| A3 | in scope | medium | CI-002 says every signal reads again, while a longer list shows a notice | spec.md CI-002 | sol | fix: CI-002 names both outcomes |
| A4 | in scope | medium | Home would read activity for up to 500 artifacts on each signal | spec.md FR-005, plan.md Design 4 | sonnet | fix: activity only for artifacts whose latest flow run finished; the edge is an assumption; read count in T011's test |
| A5 | in scope | low | US1.3 and US1.4 have no named test | tasks.md T011 | sonnet | fix: named in T011 |
| A6 | in scope | low | "paridade" in an English requirement | spec.md FR-011 | sonnet | fix: "parity" |
| A7 | out of scope | | Coalescing Home's reads on bursts of signals | plan.md Design 4 | sonnet | needs decision: T020 |

Verdict: pass. Every in-scope finding was a mechanical alignment and is applied.

Follow-ups from review: T020 (needs decision, coalescing Home's reads, sonnet, artifact review round 1).

## Review round 1: code review of the branch diff from b7105f1

| Reviewer | Model | Session | Dispatched | Started | Finished | Findings |
| -------- | ----- | ------- | ---------- | ------- | -------- | -------- |
| 1 | openai/gpt-6.1-sol | ses_d888c2d85ffeI3QcgXIzGB2r19 | 2026-12-15T02:06:29Z | 2026-12-15T02:06:51Z | 2026-12-15T02:08:03Z | 2 |
| 2 | claude-agent/sonnet | ses_d888bf255ffezk7vjMLfhnyZ5W | 2026-12-15T02:06:29Z | 2026-12-15T02:07:13Z | 2026-12-15T02:07:13Z | 6 |

| ID | Scope | Severity | Finding | Location | Found by | Decision |
| -- | ----- | -------- | ------- | -------- | -------- | -------- |
| C1 | in scope | high | A Load more in flight, or one replacing a signal's reread, can drop the "list changed" notice (CI-002) | screens/Artifacts.tsx, list.ts | both | fix: `settle` counts signals the rows cover; tests in list.test.ts |
| C2 | in scope | medium | No test of a successful version file download | studio-api.contract.ts | sol | fix: HTTP adapter test with an injected fetch in list.test.ts, with the collection stream's `ready` |
| C3 | in scope | medium | Review waits count under "Waiting for you" while CI-001 says only needs-me | spec.md CI-001 | sonnet | fix: CI-001 and US1 name review waits as their own rows, as FR-005 says |
| C4 | in scope | low | A refused first page after a filter change shows Loading for good | screens/Artifacts.tsx | sonnet | fix: Try again instead |
| C5 | in scope | low | Download link not in the document and URL revoked at once | files.tsx | sonnet | fix |
| C6 | in scope | low | Step page keeps a download error after a success | screens/Step.tsx | sonnet | fix |
| C7 | in scope | low | Spec status still Draft | spec.md | sonnet | fix |

Verdict: fix and run round 2.

## Review round 2: code review of the branch diff from b7105f1

| Reviewer | Model | Session | Dispatched | Started | Finished | Findings |
| -------- | ----- | ------- | ---------- | ------- | -------- | -------- |
| 1 | openai/gpt-6.1-sol | ses_d8887b1efffer6IkbJYcsJo7No | 2026-12-15T02:11:31Z | 2026-12-15T02:11:46Z | 2026-12-15T02:13:25Z | 1 |
| 2 | claude-agent/sonnet | ses_d88878d85ffey0ncvVxPJ6EPmd | 2026-12-15T02:11:31Z | 2026-12-15T02:12:00Z | 2026-12-15T02:14:45Z | 3 |

| ID | Scope | Severity | Finding | Location | Found by | Decision |
| -- | ----- | -------- | ------- | -------- | -------- | -------- |
| D1 | in scope | medium | The flow filter must follow "the run of that flow"; the fake follows the latest run | studio-api.fake.ts | sol | fix: Studio's query (`postgres-studio-store.ts`) matches the latest run overall and a step only while it runs; the spec now says so, the fake's step filter requires a running run, and a contract test pins both on the fake and Studio |
| D2 | in scope | medium | Home reloads the unversioned list on every collection signal | screens/Home.tsx | sonnet | fix: only when Home opens and on Refresh |
| D3 | in scope | low | Home and the list read at mount and again on `ready` | screens/Home.tsx, screens/Artifacts.tsx | sonnet | rejected: the mount read keeps the screen readable when the stream cannot open, as the artifact screens do |
| D4 | in scope | low | Load more that restarted from the first page keeps a covered notice | list.ts | sonnet | fix: `settle` treats a one-page answer as a first page |
| D5 | out of scope | | The filter effect's dependency comment; Live shown only after `ready` | screens/Artifacts.tsx, follow-hook.ts | sonnet | needs decision: none recorded, observations only |

Verdict: continue; no blocker or high finding remains.

Follow-ups from review: T020 (needs decision, from the artifact review).
