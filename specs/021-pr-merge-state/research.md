# Research

The existing adapter reads PR, check runs and commit statuses; a failed check-run request makes the whole read unreachable. The existing domain decides conflicts and failed statuses before requesting a behind update; readiness needs mergeability, no block and passed checks. See `github-code-host.ts` and `merge.ts`.

Alan chose PR aggregate readiness because the fine-grained token cannot read check runs in the reported staging observation. This report has not been independently rechecked in this worktree. He chose waiting for unstable rather than treating it as a definite failed check; the risk is a timeout instead of `onFail`. The approved alternatives and mapping are in [plan-proposal.md](plan-proposal.md).
