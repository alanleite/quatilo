# Review and artifact contracts

The code-host observation includes GitHub's review decision for the same head as its REST observation. An inaccessible, malformed, partial or inconsistent GraphQL response is an unreachable observation. A required review or requested changes on any unmerged PR pauses the merge timeout; an unknown observation, including an unreachable code host, preserves the last known pause state. Detected conflicts, failed checks and closures keep their existing immediate handling. On leaving review wait the remaining budget resumes. Observations alone never initiate a GitHub approval.

The Orchestrator emits a fact on entering or leaving a review wait, with the execution identifier. Studio's artifact event API exposes that transition and Runner's PR-ready fact; the reference client derives current state and clears waits on step or execution end, not merely the latest historical occurrence. Links accept only HTTP(S) URLs without credentials.
