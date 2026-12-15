# Verification

## Critical invariant mutation tests

- CI-001: temporarily returned the selected identity before the frozen-identity and content checks in `checkedRollout`. `bun test apps/orchestrator/test/app/execution.test.ts -t 'a rollout execution freezes both approved files and rechecks them before dispatch'` failed: a second work item was dispatched after a content mismatch. Restored the guard and the same command passed.
- CI-002: temporarily disabled the `existence !== "present"` guard in `observeRollout`. `bun test apps/orchestrator/test/app/merge.test.ts -t 'a confirmed absent resource never merges'` failed: both pull requests merged on absent evidence. Restored the guard and the same command passed.

These mutations were separate and were not committed. They show that the named focused tests detect these specific guard removals; they do not prove all failure modes.

## Spec Kit convergence

Checked both stories' nine scenarios, FR-001–FR-012, SC-001–SC-005, both critical invariants and the plan's compatibility and storage decisions. The rollout resolution boundary needed one correction (T030): both Studio and the Orchestrator now distinguish rollout holds from manually resolvable merge outcomes. The regression failed before the correction and passed after it. Review follow-ups T027–T029 and T031–T033 await decisions outside this slice.

## Code review round 1

| Model | Session | Dispatched (UTC) | Started | Finished | Findings |
| --- | --- | --- | --- | --- | --- |
| `openai/gpt-6.1-sol` | `ses_d888dc3b4ffeXt2e2oRjbppQgs` | 02:04:39 | 02:05:21 | 02:07:48 | 1 blocker |
| `claude-agent/sonnet` | `ses_d888dc3afffeRchfWQZGdc2Qui` | 02:04:39 | 02:05:23 | 02:08:10 | 2 medium, 2 low, 3 out of scope |

| Scope | Severity | Finding | Location | Found by | Decision |
| --- | --- | --- | --- | --- | --- |
| In scope | Blocker | An unreadable checked merge hid a concurrent external merge. | `apps/orchestrator/src/domain/merge.ts` | GPT | Preserve the external hold and record a checked late answer without completing the run. The existing race regression now asserts the hold and both records. |
| In scope | Medium | The task and screenshot notes implied the guarantee page changed in this PR. | `tasks.md`, this file | Sonnet | Clarify that #105 already published the shared text. |
| In scope | Low | Identity equality depended on JSON property order. | `apps/orchestrator/src/app/context.ts`, `apps/orchestrator/src/domain/decisions.ts` | Sonnet | Compare the six identity fields explicitly. |
| In scope | Low | The contract omitted restart behavior after plugin configuration invalidation. | `contracts/rollout.md` | Sonnet | Document the adapter's behavior. |
| Outside closed read list | Medium | The Orchestrator accepted a resolution fact for a rollout hold. | `apps/orchestrator/src/domain/resolution.ts` | Sonnet | Excluded from the formal round because the file was outside its read list and diff. Independently confirmed against FR-007 and FR-012 and fixed through convergence task T030. |
| Out of scope |  | Historical branch ownership, alternate resource-hold exit and additional PR details after an external hold. | `apps/orchestrator/src/domain/merge.ts` | Sonnet | T031–T033. |

Verdict: fix and run round 2.

## Code review round 2

| Model | Session | Dispatched (UTC) | Started | Finished | Findings |
| --- | --- | --- | --- | --- | --- |
| `openai/gpt-6.1-sol` | `ses_d88832d85ffeNkixexjicO0vUo` | 02:16:31 | 02:16:46 | 02:17:48 | None |
| `claude-agent/sonnet` | `ses_d88832cf3ffegAagta1pNNcylE` | 02:16:31 | 02:16:54 | 02:19:42 | None |

Sonnet supplemented its initial read in the same session. Its review covered the approval and merge invariants, stores, provider and code-host adapters, Studio projection, the two new schemas and the example. It did not read all test bodies, the full Web implementation or all changed documentation. The brief allowed only the specified diff and UTC time commands; Sonnet reported one additional read-only `git diff --stat` invocation.

Verdict: pass; no blocker or high finding and no new follow-up.

## Automated checks

- After the review fixes, the focused Orchestrator run passed 69 tests across four files. `bun run check` passed 2,939 tests across 210 files and all other checks in 172.6 s of a 480 s budget, including the 55 exported schemas.
- A full integration attempt finished with 835 passes, 13 failures and four errors in 376.6 s while another full suite ran concurrently under a different lock command. The last attempt was cancelled while waiting for the shared lock, before running any tests. The merge queue runs the full suite once on the rebased head before merge.
- After #103 merged, the feature was rebased onto `e294a03`, retaining both sets of end-to-end scenarios and the updated Build status. At `116e3d7`, `bun run check` passed in 19.1 s and `bun run check:fast` passed in 12.8 s, each with 2,939 tests across 210 files. `contracts:check` verified all 55 schemas. An earlier check exceeded the 60 s fast-check budget under concurrent test load.
- `bun run test:integration apps/orchestrator/test/integration/orchestrator.e2e.test.ts` passed all 14 cases in 34.8 s on the same base. The rollout cases exercise Studio approval and a checked merge with durable admission, an absent resource, and an external merge held without admission. This uses disposable PostgreSQL, local bare repositories, simulated providers and a code-host stand-in.
- A second focused integration run passed 170 tests across ten files in 55.4 s: Orchestrator alerts, capability plugins, code host and launch simulation; Studio PostgreSQL store; Studio Web HTTP contract, pages, sessions and version files; and the contract export CLI. Together, the two focused runs passed 184 tests across eleven files.

## Visual review

- Site: `concepts.png`, `workspace.png`, `studio.png`, `orchestrator.png` and `build-rollout-rebased.png` show the changed sections of five pages. Build status was recaptured after #103 merged. `guarantees.png` confirms the shared pending-request guarantee already published by #105.
- Studio Web: `studio-current-live.png` and `studio-history-live.png` show different file contents for the current and previous version, served over synthetic HTTP endpoints. `studio-pending-live.png` shows the pending panel and paused merge after an external merge, without a manual-resolution button.
- Captures are under `.openchamber/screenshots/`. The disposable browser rendered the built site and the browser app; all captures were reviewed. The Studio Web screenshots use synthetic data.
