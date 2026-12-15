# Research: experiment providers

## Foundation and conformance

- **Decision**: Reuse the version 1 experiments boundary and generic kit; add one common experiment suite, run against all three providers.
- **Rationale**: The draft 045 `contracts/capabilities.md` defines configure, assign and observe. Its `packages/contracts/src/domain/capabilities.ts` currently defines their strict schemas. Its host suite demonstrates metrics; `packages/contracts/src/testing/index.ts` exports a generic `pluginConformance` that checks the envelope, schema and identifiers. Neither establishes experiment-specific semantics. These files are in active development and are not proof of final behavior.
- **Alternatives**: Separate tests per provider would permit drift; importing another capability would defeat independent review.

## Assignment and uncertainty

- **Decision**: Deterministic, documented equal allocation from a stable encoding of experiment, subject and ordered variant configuration, using a stable hash with test vectors; never use runtime randomness. The host must check returned membership against known configuration, and reconcile an uncertain operation before retry.
- **Rationale**: Subject and experiment are stable contract inputs. The current 045 schema accepts duplicate variants and its interpreter checks identifiers and state but does not check assignment membership. Revisit the final base implementation before changing it.
- **Alternatives**: Random assignment breaks repeatability; persisting each subject introduces unnecessary personal-data retention. Weighted allocation needs a contract change beyond the goal.

## Persistence and mock

- **Decision**: Keep simulator state outside the read-only workspace and isolate it in temporary test directories. Use a separate network-free fake service boundary for the mock and an in-memory fake.
- **Rationale**: A process-per-invocation must recover configurations and operation results after restart. Different boundaries should pass identical behavior tests.
- **Alternatives**: Workspace writes violate workspace ownership; a real hosted service violates the task's constraints.

The branch was rebased on the open foundation PR #85. Its public kit exports `pluginConformance`; the host loads a default-exported function from each package in a fresh process. The concrete provider layout and assignment verification need to account for this protocol. No implementation prototype was executed; these are design proposals, not implemented claims.
