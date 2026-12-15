# Analysis: The Orchestrator, up to the merge

`/speckit.analyze` in delegated mode: the artifact review of the `quatilo-review` skill on `spec.md`, `plan.md`, `tasks.md` and the design documents, before implementation.

## Review round 1: artifact review of specs/016-orchestrator

| Reviewer | Model | Session | Dispatched | Started | Finished | Findings |
| -------- | ----- | ------- | ---------- | ------- | -------- | -------- |
| A | openai/gpt-6.1-sol | ses_da87f61e6ffejh0fQFa3qiBfq2 | 2026-12-08T21:12:43Z | 2026-12-08T21:12:59Z | 2026-12-08T21:13:37Z | 2 |
| B | claude-agent/sonnet | ses_da87f37e8ffeoQCETOAbhCRl4G | 2026-12-08T21:12:43Z | 2026-12-08T21:13:08Z | 2026-12-08T21:13:08Z | 11, and 3 out of scope |

| ID | Scope | Severity | Finding | Location | Found by | Decision |
| -- | ----- | -------- | ------- | -------- | -------- | -------- |
| F1 | in scope | high | An empty check list could not tell a required check that has not reported from a repository with no checks | research.md R7, contracts/code-host.md | A | fix: `blocked` from GitHub's `mergeable_state` holds the merge; required checks are how a repository makes the merge wait; residual limit for non-required checks not yet created recorded in R7 |
| F2 | in scope | high | A `merge` step before other steps, or two of them, had no meaning | data-model.md, contracts/workspace.md | A | fix: at most one `merge` step, the last (FR-003, R14) |
| F3 | in scope | medium | The merge itself was not approval-checked | spec.md FR-008, CI-001 | B | fix: FR-008 and CI-001 cover the merge step's start and each merge |
| F4 | in scope | medium | A conflict or failing check after a partial merge had no rule | spec.md FR-015 | B | fix: it stops the run for a person |
| F5 | in scope | medium | A service with no pull request, or a closed one, was undefined | spec.md FR-013 | B | fix: it takes no part |
| F6 | in scope | medium | Check lists beyond one page could hide a failing check | contracts/code-host.md | B | fix: `per_page=100`, a larger `total_count` is pending |
| F7 | in scope | medium | An unreachable code host during observation had no behavior | spec.md FR-013, FR-018 | B | fix: it means waiting |
| F8 | in scope | medium | The third refused merge with nothing merged had no rule or kind | spec.md FR-017, contracts/facts.md | B | fix: cancels with `merge-refused` |
| F9 | in scope | medium | Several edge cases had no named test | tasks.md T012, T013 | B | fix: named in T005, T010, T012, T013, T016 |
| F10 | in scope | low | Quoted `.env` values | contracts/workspace.md | B | fix: one pair of quotes removed |
| F11 | in scope | low | Invalid workspace files during the merge step | spec.md FR-018 | B | fix: `setup` cancel at the step's start, waiting during it |
| F12 | in scope | low | Stale status line | spec.md:7 | B | fix |
| F13 | in scope | low | The merge state's wait and refusals on re-entry | data-model.md | B | fix: created anew on each entry |
| F14 | out of scope | | `draft` and `unstable` not mapped | contracts/code-host.md | B | needs decision: a draft is not mergeable and waits; unstable concerns non-required checks, which the check list already reads |
| F15 | out of scope | | Version names `<flow>-<step>` could collide across flow runs | spec.md FR-009 | B | rejected: a flow runs once on an artifact (Studio), so the names are unique |
| F16 | out of scope | | A stopped run did not hold a later listener | spec.md FR-006 | B | fix, as it is a defect of FR-006: a run stopped for a person holds the artifact like one going |

All fixes are corrections that align the artifacts with what the spec and the pages already say (unknown is not success, nothing reverts a merge, approval at every dispatch); none adds a component, dependency or capability.

Verdict: fix and run round 2.

## Review round 2: artifact review of specs/016-orchestrator

| Reviewer | Model | Session | Dispatched | Started | Finished | Findings |
| -------- | ----- | ------- | ---------- | ------- | -------- | -------- |
| C | openai/gpt-6.1-sol | ses_da87c373effewdSNX3UriIc2Ij | 2026-12-08T21:16:11Z | 2026-12-08T21:16:26Z | 2026-12-08T21:17:12Z | 1 |
| D | claude-agent/sonnet | ses_da87c0c93ffeUtCASIFjhRpK73 | 2026-12-08T21:16:11Z | 2026-12-08T21:16:36Z | 2026-12-08T21:17:49Z | 6, and 2 out of scope |

| ID | Scope | Severity | Finding | Location | Found by | Decision |
| -- | ----- | -------- | ------- | -------- | -------- | -------- |
| G1 | in scope | high | After a lost merge answer, the port could not give the merge commit the `pull-request.merged` fact requires | contracts/code-host.md | C | fix, a mechanical correction aligning the port with contracts/facts.md: `mergeCommit` from `merge_commit_sha` |
| G2 | in scope | medium | A pull request closed during the wait would be skipped and the others merged | spec.md FR-013 | D | fix: pull requests are fixed at the first observation and read again by number; one closed meanwhile cancels or stops |
| G3 | in scope | medium | A draft mapped as ready | contracts/code-host.md | D | fix: a draft is `blocked` |
| G4 | in scope | medium | A queued or refused branch update repeated every observation | spec.md FR-014 | D | fix: once per observed head; a refusal waits |
| G5 | in scope | low | When the setup checks run was stated two ways | spec.md FR-018 | D | fix: at the run's start and the merge step's start |
| G6 | in scope | low | Status line | spec.md:7 | D | fix |
| G7 | in scope | low | No named test for a workspace with nothing to start | tasks.md T012 | D | fix |
| G8 | out of scope | | Several open pull requests for the same head | contracts/code-host.md | D | needs decision: the first is taken; GitHub allows one open pull request per head and base |
| G9 | out of scope | | An `http://` `codeHost.apiUrl` would send the token in clear | contracts/workspace.md | D | needs decision: the workspace is trusted; refusing `http` would also refuse the local stand-in the tests use |

Verdict: the extra round's high finding was a mechanical correction, fixed with the others; no further round. The artifacts go to implementation.

## Code review round 1: the branch against main ff8b3be

| Reviewer | Model | Session | Dispatched | Started | Finished | Findings |
| -------- | ----- | ------- | ---------- | ------- | -------- | -------- |
| E | openai/gpt-6.1-sol | ses_da821b1acffeWT9yyevnfhm6CL | 2026-12-08T22:55:03Z | 2026-12-08T22:55:19Z | 2026-12-08T22:56:29Z | 2 |
| F | claude-agent/sonnet | ses_da82186b8ffewH06cE1F1Nh0gb | 2026-12-08T22:55:03Z | 2026-12-08T22:55:29Z | 2026-12-08T23:03:12Z | 4, and 5 out of scope; its first answer covered part of the diff, and it was asked to complete it |

| ID | Scope | Severity | Finding | Location | Found by | Decision |
| -- | ----- | -------- | ------- | -------- | -------- | -------- |
| H1 | in scope | blocker | Waiting after recording a pull request merged by someone else discarded it, and a timeout then cancelled instead of stopping for a person | apps/orchestrator/src/domain/merge.ts | E | fix: the wait takes the decision so far; test of a pull request merged meanwhile with the other pending or unreachable, and a timeout (fails without the fix) |
| H2 | in scope | high | Services or `orchestrator.yaml` made invalid during the merge step's wait did not hold the merge, and invalid options fell back to GitHub's public API | apps/orchestrator/src/app/watch-merges.ts, src/main.ts | E | fix: both are checked before every observation and mean waiting; invalid options make the adapter send nothing; tests |
| H3 | in scope | medium | Two files with the same listener or execution id kept the first | apps/orchestrator/src/domain/workspace.ts | F | fix: both are refused and named; test |
| H4 | in scope | low | A merge answered with a rate limit counted as refused | apps/orchestrator/src/adapters/github-code-host.ts | F | fix: 429, or 403 naming a rate limit, is unknown and read again; test |
| H5 | in scope | low | An update of a branch that never reached the code host was not asked again at the same head | apps/orchestrator/src/domain/merge.ts | F | fix: an unreachable answer clears the asked head; test |
| H6 | in scope | low | A stop for an unknown merge outcome left the merge step's start without an end | apps/orchestrator/src/domain/merge.ts | F | fix: the step ends failed before the stop; test |
| H7 | in scope | low | The merge watcher's poll interval was read outside its error handling | apps/orchestrator/src/main.ts | F (listed as out of scope) | fix: an error there falls back to the default interval |
| H8 | out of scope | | Several open pull requests for one head | github-code-host.ts | F | needs decision: T025 |
| H9 | out of scope | | More than 100 checks wait for the timeout | github-code-host.ts | F | rejected: safe by design (R7) |
| H10 | out of scope | | `..` accepted as an owner or repository name | apps/orchestrator/src/domain/github.ts | F | needs decision: T027 |
| H11 | out of scope | | An `http://` `apiUrl` sends the token in clear | workspace.ts | F | needs decision: T026 |

Verdict: fix and run round 2.

## Code review round 2: the branch with round 1's fixes

| Reviewer | Model | Session | Dispatched | Started | Finished | Findings |
| -------- | ----- | ------- | ---------- | ------- | -------- | -------- |
| G | openai/gpt-6.1-sol | ses_da81d73d5ffeabLKNhHypfTjGx | 2026-12-08T22:59:40Z | 2026-12-08T22:59:57Z | 2026-12-08T23:03:13Z | 3 |
| H | claude-agent/sonnet | ses_da81d46c3ffe6wOKecPdyRg6wD | 2026-12-08T22:59:40Z | 2026-12-08T23:00:07Z | 2026-12-08T23:01:44Z | 2, and 5 out of scope |

| ID | Scope | Severity | Finding | Location | Found by | Decision |
| -- | ----- | -------- | ------- | -------- | -------- | -------- |
| J1 | in scope | high | A version name `<flow>-<step>` over 64 characters, or two pairs giving the same name, made the work item invalid, and the refused enqueue stopped the fact reader | apps/orchestrator/src/domain/approval.ts | G | fix: an unsafe or repeated name refuses the dispatch, which cancels the run; tests |
| J2 | in scope | medium | A branch still behind past the wait time was updated again instead of ending the step | apps/orchestrator/src/domain/merge.ts | G | fix: no update once the wait passed; test |
| J3 | in scope | medium | An unreadable `services/` folder read as empty, so an observed merge went on | apps/orchestrator/src/adapters/folder-workspace.ts | G | fix: only a missing folder is empty; another error is an unreadable file; test |
| J4 | in scope | medium | A 200 answer with an unexpected body threw, so the run stayed in its merge step | apps/orchestrator/src/adapters/github-code-host.ts | H | fix: checked, unreachable; test |
| J5 | in scope | low | A merge refused because the head moved counted toward the three refusals | apps/orchestrator/src/adapters/github-code-host.ts, src/testing/code-host.fake.ts | H | fix: 409 is unknown, read again and merged at the new head when ready; contract suite updated |
| J6 | out of scope | | A failing fact handler stops the reader for every artifact | apps/orchestrator/src/app/handle-fact.ts | H | needs decision: T028; the fact log's rule for a failing handler |
| J7 | out of scope | | A defect in one run is reported at every pass | apps/orchestrator/src/app/watch-merges.ts | H | rejected: the report is what calls a person; a back-off is a later hardening |
| J8 | out of scope | | T025, T026, T027 again | | H | already follow-ups |

Verdict: the extra round's findings, the high one included, were fixed within the fix limit, each with a test; per the skill no third round runs. The full check follows.

## Code review of the later isolation change, round 1

The lead authorized the Runner and CLI changes after the earlier review. This round covers the changes since `f9cfdc7`, including the sync with spec 015. The lead excluded the configured Sonnet reviewer for this work and authorized the configured OpenAI Terra fallback.

| Reviewer | Model | Session | Dispatched | Started | Finished | Findings |
| -------- | ----- | ------- | ---------- | ------- | -------- | -------- |
| I | openai/gpt-6.1-sol | ses_da7f37974ffejr4zOPRpLkzppf | 2026-12-08T23:45:17Z | 2026-12-08T23:45:47Z | 2026-12-08T23:47:20Z | 2 |
| J | openai/gpt-6.1-terra | ses_da7f3796effebq6kkzqsCQt7rb | 2026-12-08T23:45:17Z | 2026-12-08T23:46:16Z | 2026-12-08T23:46:29Z | 3 |

| ID | Scope | Severity | Finding | Location | Found by | Decision |
| -- | ----- | -------- | ------- | -------- | -------- | -------- |
| K1 | in scope | high | A symlinked workspace root could be copied as a link to the original, exposing `.env` | apps/runner/src/adapters/disk-run-folders.ts | I | fix: resolve the root before copying; disk and container tests |
| K2 | in scope | high | A workspace `.env` linked to a differently named file in the credentials mount exposes the token | apps/runner/src/adapters/disk-run-folders.ts | J | fix: refuse the credentials mount if it contains that file; omit same-inode aliases from the copy; tests |
| K3 | in scope | high | An off-host repository could be mapped to an unrelated GitHub repository | apps/orchestrator/src/domain/github.ts | I, J | fix: validate GitHub hosts and accept local paths only with the loopback test API; tests |
| K4 | in scope | medium | Invalid Orchestrator options could prevent Studio and non-code sessions from starting | apps/cli/src/app/up.ts | J | fix: disable code sessions while leaving the other components available; test |

Verdict: fix and run one extra round after the full check.

## Code review of the later isolation change, round 2

| Reviewer | Model | Session | Dispatched | Started | Finished | Findings |
| -------- | ----- | ------- | ---------- | ------- | -------- | -------- |
| K | openai/gpt-6.1-sol | ses_da7e6493bffeW0S8nfgzzqFcK6 | 2026-12-08T23:59:39Z | 2026-12-09T00:00:35Z | 2026-12-09T00:02:31Z | 0 |
| L | openai/gpt-6.1-terra | ses_da7e64930ffeOPf4VcB7fu46ke | 2026-12-08T23:59:39Z | 2026-12-09T00:00:11Z | 2026-12-09T00:00:28Z | 1 |

| ID | Scope | Severity | Finding | Location | Found by | Decision |
| -- | ----- | -------- | ------- | -------- | -------- | -------- |
| L1 | in scope | high | Hard links to `.env.*` or nested environment files are not checked against their other names, unlike the root `.env` | apps/runner/src/adapters/disk-run-folders.ts:202 | L | exception pending the maintainer's decision: T029; reproduced with `.env.production` hard-linked as `alias`: `copyWorkspace` returned `copied` and the alias was present. This can expose undeclared credentials, violating constitution principle VI |

Verdict: continue with the exception pending the maintainer's decision; no further review round.
