# Analysis: The Runner works across repositories

`/speckit.analyze` with the `quatilo-review` artifact review, in delegated mode: no person answers this session, so in-scope fixes were applied as the smallest edits and are listed here for the maintainer with the pull request.

## Review round 1: artifact review of specs/015-runner-repositories

| Reviewer | Model | Session | Dispatched | Started | Finished | Findings |
| -------- | ----- | ------- | ---------- | ------- | -------- | -------- |
| 1 | openai/gpt-6.1-sol | ses_da87fb075ffe50yh7mrUrb7T3n | 2026-12-08T21:12:21Z | 2026-12-08T21:12:38Z | 2026-12-08T21:13:18Z | 5 |
| 2 | claude-agent/sonnet | ses_da87f8ac9ffeP4Ix0k1TGA2x8p | 2026-12-08T21:12:21Z | 2026-12-08T21:12:47Z | 2026-12-08T21:13:45Z | 12, 5 out of scope |

| ID | Scope | Severity | Finding | Location | Found by | Decision |
| -- | ----- | -------- | ------- | -------- | -------- | -------- |
| A1 | in scope | high | A pull request that failed to open, or was never reached after a refused push, is never opened by a retry that changes nothing | spec.md FR-016, research.md R8 | both | fix: FR-016 ensures the pull request of every branch that exists after the pushes and holds commits its base does not; R7 adds `ahead`; the result's pull request no longer depends on `pushed` |
| A2 | in scope | high | Git metadata detection by staged gitlinks misses `.git` entries Git skips | research.md R7, spec.md FR-019 | both | fix: a walk without following links (refined in round 2, B4) |
| A3 | in scope | high | FR-021 forbade reading the token to prepare private repositories | spec.md FR-021 | both | fix: the token is read when the Runner reaches a remote or the code host |
| A4 | in scope | high | Pushes went on after a cancel or a lost lease | research.md R8 | openai/gpt-6.1-sol | fix: the cancel is checked before each push |
| A5 | in scope | medium | `startCommit` meant two things for `from-scratch` | data-model.md | both | fix: always the branch's head, or the base's where it did not exist |
| A6 | in scope | medium | `from-scratch` with no change asked GitHub for a pull request with nothing to merge | spec.md US5.4 | claude-agent/sonnet | fix: covered by A1's rule; no pull request for a branch with no commits of its own |
| A7 | in scope | medium | A repository could name a Git transport that runs a command, such as `ext::` | research.md R10 | claude-agent/sonnet | fix: `GIT_ALLOW_PROTOCOL=file:https:ssh`, FR-022 |
| A8 | in scope | medium | Git 2.29 was the stated minimum, while the environment rules need 2.32 | plan.md, research.md R10 | claude-agent/sonnet | fix: 2.32, checked at start with exit code 2 |
| A9 | in scope | low | Paths compared without resolving links | contracts/workspace-services.md | claude-agent/sonnet | fix: real paths |
| A10 | in scope | medium | SC-007 said every test passes unchanged while the simple paid run changes | spec.md SC-007 | claude-agent/sonnet | fix: SC-007 and R12 keep every check of that run |
| A11 | in scope | low | Missing tests: a partial push, a lost lease, a symbolic link, no token in events | tasks.md | claude-agent/sonnet | fix: added to T011, T014, T017 |
| A12 | in scope | low | workspace.md listed in FR-025 but not in the plan | plan.md, tasks.md | claude-agent/sonnet | fix: refined in round 2, B7 |
| A13 | in scope | low | The branch rule's wording was ambiguous | contracts/step-request.md | claude-agent/sonnet | fix: the exact pattern, with tests |
| A14 | out of scope | | Secrets in what a session wrote; the token sent to any HTTPS host; cache garbage; repository normalisation; preparation past the timeout | | claude-agent/sonnet | needs decision: T025 to T029 |

Verdict: fix and run round 2.

## Review round 2: artifact review of specs/015-runner-repositories

| Reviewer | Model | Session | Dispatched | Started | Finished | Findings |
| -------- | ----- | ------- | ---------- | ------- | -------- | -------- |
| 1 | openai/gpt-6.1-sol | ses_da87ce8a6ffeVejUwVMCv3FBCU | 2026-12-08T21:15:28Z | 2026-12-08T21:15:41Z | 2026-12-08T21:16:16Z | 3 |
| 2 | claude-agent/sonnet | ses_da87cc2e9ffei6pRm987C4Ufbm | 2026-12-08T21:15:28Z | 2026-12-08T21:15:50Z | 2026-12-08T21:17:57Z | 5, 4 out of scope |

| ID | Scope | Severity | Finding | Location | Found by | Decision |
| -- | ----- | -------- | ------- | -------- | -------- | -------- |
| B1 | in scope | blocker | A session can replace a working tree's root with a link to a folder on the machine, which the Runner's Git would then commit and push | research.md R4, R7 | both | fix: one mount per working tree, so its root cannot be replaced, and an `lstat` check of each root before any Git command (FR-012, FR-019) |
| B2 | in scope | high | T002 still refused a pull request with `pushed: false`, which A1 requires | tasks.md T002 | openai/gpt-6.1-sol | fix: refinement removed, test added |
| B3 | in scope | high | No test of a push whose answer is lost after the remote took it | tasks.md T017 | openai/gpt-6.1-sol | fix: added to T017 |
| B4 | in scope | medium | Refusing `.git` in ignored folders fails sessions that install dependencies, at every attempt | spec.md FR-019 | claude-agent/sonnet | fix: only `.git` outside ignored paths, by `git check-ignore` |
| B5 | in scope | medium | Missing tests: `update` on a branch already holding the base or absent, GitHub's `422`, a cancel during preparation | tasks.md | claude-agent/sonnet | fix: added to T011, T015, T017 |
| B6 | in scope | low | FR-012 and the contract described `repositories.json` differently | spec.md FR-012 | claude-agent/sonnet | fix: FR-012 follows the contract |
| B7 | in scope | low | FR-025 and T023 disagreed on workspace.md | spec.md FR-025 | claude-agent/sonnet | fix: Status states the built format; workspace.md keeps its illustration |
| B8 | out of scope | | Cache refs left by a killed Runner; a session's `.gitattributes` or `.gitignore` hiding files | | claude-agent/sonnet | needs decision: T030, T031 |

Verdict: continue with follow-ups. Round 2 was the extra round; its blocker and high findings had a fix inside the files already touched, applied after the round and not reviewed by another round, as the skill allows no third one. The code review after `/speckit.converge` reviews them in the code.

Follow-ups from review: T025 to T031, all `needs decision`, in tasks.md.

## Code review round 1: code review of the branch diff from fcd9e18

| Reviewer | Model | Session | Dispatched | Started | Finished | Findings |
| -------- | ----- | ------- | ---------- | ------- | -------- | -------- |
| 1 | openai/gpt-6.1-sol | ses_da85f3dd8ffeI2JeKeMoqWs3XD | 2026-12-08T21:47:37Z | 2026-12-08T21:48:05Z | 2026-12-08T21:49:08Z | 3 |
| 2 | claude-agent/sonnet | ses_da85f1255ffeznXIyOBM58GbHN | 2026-12-08T21:47:37Z | 2026-12-08T21:48:16Z | 2026-12-08T21:49:24Z | 0, 3 out of scope |

| ID | Scope | Severity | Finding | Location | Found by | Decision |
| -- | ----- | -------- | ------- | -------- | -------- | -------- |
| C1 | in scope | blocker | Publishing ran after evidence that could not be stored, pushing in a run that ends `runner-failed` (FR-013, CI-005) | apps/runner/src/app/run-step.ts | openai/gpt-6.1-sol | fix: publish only with no failure observed so far; test added, seen failing without the fix |
| C2 | in scope | blocker | A runs folder inside the workspace or the credentials folder, which a container mounts whole, exposed the run folders' Git data (FR-012, CI-003) | apps/runner/src/main.ts | openai/gpt-6.1-sol | fix: `mountProblems` refuses such a runs folder when `code` is configured; domain test added |
| C3 | in scope | high | A cancel during the last push was not recorded, so the run could succeed | apps/runner/src/app/run-step.ts | openai/gpt-6.1-sol | fix: the cancel is recorded again after publishing; test added, seen failing without the fix |
| C4 | out of scope | | An unreadable folder in a working tree fails as `repository-failed`, not `output-invalid`; publishing is bounded only by each command's limit (as T029); the cache's stable refs are updated without compare-and-swap | | claude-agent/sonnet | rejected as defects: the outcome is a failure either way, T029 already covers the bound, and an older ref only slows the next fetch |

Verdict: fix and run round 2.

## Code review round 2: code review of the branch diff from fcd9e18

| Reviewer | Model | Session | Dispatched | Started | Finished | Findings |
| -------- | ----- | ------- | ---------- | ------- | -------- | -------- |
| 1 | openai/gpt-6.1-sol | ses_da85c6993ffe0o1N6pVlmdsOTw | 2026-12-08T21:51:00Z | 2026-12-08T21:51:12Z | 2026-12-08T21:52:38Z | 1 |
| 2 | claude-agent/sonnet | ses_da85c3dedffe0OTfDMIE5KlLtv | 2026-12-08T21:51:00Z | 2026-12-08T21:51:21Z | 2026-12-08T21:53:04Z | 2, 2 out of scope |

| ID | Scope | Severity | Finding | Location | Found by | Decision |
| -- | ----- | -------- | ------- | -------- | -------- | -------- |
| D1 | in scope | blocker | C2's fix left a runs folder equal to the workspace or the credentials folder accepted | apps/runner/src/domain/code.ts | openai/gpt-6.1-sol | fix: only the runs folder's own entry is exempt; equality cases added to the domain test |
| D2 | in scope | low | A repository URL with embedded credentials could reach a failure's reason through Git's error text | packages/contracts/src/domain/workspace/services.ts | claude-agent/sonnet | fix: `serviceSchema` refuses credentials in a URL; SSH addresses keep their user; tests added |
| D3 | in scope | low | A push the remote refuses at its own ref update ("cannot lock ref … but expected") was reported as `repository-failed`, not `branch-moved` | apps/runner/src/adapters/git-repositories.ts | claude-agent/sonnet | fix: those messages are read as a moved branch too |
| D4 | out of scope | | The `.git` walk covers ignored folders such as `node_modules`; cache refs that differ only in letter case | | claude-agent/sonnet | rejected as defects: cost only, and the cache's ref updates are best effort |

Verdict: continue. Round 2 was the extra round; its blocker had a fix inside the file already touched, applied after the round and checked by the full check, with no third round, as the skill allows.
