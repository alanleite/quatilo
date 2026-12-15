# Research

- **Decision:** Retain `execution-rollout.wait-changed` and reuse the resolution request and acknowledgement. The current `resolution.test.ts` baseline explicitly rejects both rollout stops, while `merge.test.ts` and the rollout races use the established watcher state machine. Replacing the rollout hold with a permanent stop would lose automatic recovery.
- **Decision:** For rollout requests, use the current wait fact as `causedBy`. Both handlers already read artifact facts, and the existing event envelope carries the field; no new fact version or persisted run attribute is needed. Checking only the stop kind would let a request for an old hold close a new hold of the same kind.
