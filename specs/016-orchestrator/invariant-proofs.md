# Critical invariant proofs (SC-003)

Each behavior was broken in the working tree, its tests run, the failures seen, and the file restored with `git checkout`. Run on 2026-12-08 in `apps/orchestrator`.

| Invariant | Break | Tests run | Result with the break |
| --------- | ----- | --------- | --------------------- |
| CI-001 approval, stale | `approval.ts`: a later version no longer refuses (`later.length < 0`) | `test/domain/approval.test.ts`, `test/app/execution.test.ts` | 22 pass, 3 fail |
| CI-001 approval, missing or mismatched | `approval.ts`: no counted approval no longer refuses (`approvals.length < 0`) | same | 22 pass, 3 fail |
| CI-002 outcome | `outcome.ts`: a missing `outcome.json` counts as done | `test/domain/outcome.test.ts`, `test/app/execution.test.ts` | 26 pass, 2 fail |
| CI-003 lost merge answer | `watch-merges.ts`: an unknown merge answer is merged again at once, without reading | `test/app/merge.test.ts` | 10 pass, 2 fail |
| CI-004 ready together, in order | `merge.ts`: merges when some pull request is ready instead of every one | `test/domain/merge.test.ts`, `test/app/merge.test.ts` | 25 pass, 3 fail |
| CI-005 token | `github-code-host.ts`: an unreachable read's message holds the token | `test/integration/code-host.contract.test.ts` | 11 pass, 3 fail |

A first break of CI-003, reading a pull request found `merging` as open, made no test fail: the same pass reads the pull request again by its number and records it merged, so the behavior did not break. The break above removes the read itself.
