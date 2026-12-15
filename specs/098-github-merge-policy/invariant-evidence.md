# Invariant evidence

- Required review: Temporarily removed the review predicates in merge readiness. `bun test apps/orchestrator/test/domain/merge.test.ts --test-name-pattern 'requested changes also hold'` failed with `merge` instead of `none` on a clean pull request with changes requested. Restored the predicates.
- Disallowed method: Temporarily removed the branch-rule allowed-method comparison. `bun test apps/orchestrator/test/integration/code-host.contract.test.ts --test-name-pattern 'intersects branch rules'` failed with a successful merge response instead of refusal, because the now-unchecked code issued the write. Restored the comparison.
