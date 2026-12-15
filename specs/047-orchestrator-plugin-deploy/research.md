# Research: Deploy simulation

## Foundation

Foundation PR #85 at `96b49e4` defines deploy, rollback and observe with nonempty `service`, `environment`, `version` and `operationId`; the response includes these, state and ISO time. Its host validates scope and freshness and marks dispatched uncertain effects as potentially applied. The generic `pluginConformance` checks envelope, schema and matching fields for one request; capability-specific behavioral tests must extend it.

## Action identity

**Decision**: The three simulations deduplicate identical action identifiers and reject conflicting reuse. Rollback always names its target version.

**Rationale**: A lost response is not proof of non-execution; target identity prevents unrelated results from satisfying a request.

**Alternatives**: Blind retry risks repeated effects; provider-specific semantics make the shared suite misleading.

## Persistence

**Decision**: Local simulation state is outside the read-only workspace; safely serialize or refuse concurrent writes, validate state, and atomically replace complete state. If safe recovery cannot be established, fail closed.

**Evidence**: A local Bun throwaway prototype wrote a temporary JSON file, renamed it, and read the expected action back. This proves only ordinary read-back, not crash durability, locking or correctness under concurrency; those need implementation tests.

**Alternative**: In-memory state alone cannot survive the foundation's separate worker invocations; a database or external service adds an unrequested dependency.

## Boundary

**Decision**: Reuse the foundation's schemas, worker and generic kit, extending with one behavioral suite for the three providers.

**Alternative**: Independent tests per provider can drift and do not establish interchangeability.
