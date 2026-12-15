# Research: required reviews

## Review decision

- Decision: Read GitHub GraphQL `reviewDecision` in a narrowly isolated adapter call. `REVIEW_REQUIRED` and `CHANGES_REQUESTED` pause the timeout; `APPROVED` and null do not. Never bypass GitHub's aggregate merge state.
- Rationale: GitHub documents `REVIEW_REQUIRED` as a review required before merge and `CHANGES_REQUESTED` as changes requested. `BLOCKED` only says the merge is blocked. The lead chose to pause the clock even when an indistinguishable blocker coexists and resume the remaining budget afterward.
- Alternatives: Counting reviews locally duplicates GitHub policy; broader permissions were explicitly rejected.
- Evidence: On 2026-12-09 the staging fine-grained token read `reviewDecision: null` for a private test repository's PR #1; the repository had no applicable rules. The required and approved values are not yet proven against a real protected PR.

## Atomicity

- Decision: Compare the GraphQL head OID with the REST head and fail closed on mismatch, errors or unrecognized values.
- Rationale: A review of one head must not authorize another. The aggregate state and merge's expected head provide additional safeguards.
- Alternatives: Treating a failed GraphQL read as no requirement could merge without a known review decision.
