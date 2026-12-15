# Data model: Deploy simulation

Foundation PR #85 at `96b49e4` is the source of truth for request and response schema.

## Target

`service`, `environment`, `version`: stable nonempty strings, compared exactly. Rollback names the desired version explicitly.

## Action

`operationId`: stable nonempty string, uniquely bound within a provider's state to `operation` (`deploy` or `rollback`) and target. Reusing the same identifier with identical operation and target returns the same record without a second effect; any other reuse is refused without mutation. Observation requires the original identifier and exact target.

## Observation

Foundation state is `pending`, `applied`, `failed` or `unknown`; `observedAt` is an ISO timestamp. Unknown action or mismatched target cannot yield `applied`. Host validation treats pending, failed, unknown, invalid, missing, stale and future observations as hold; a pre-dispatch invalid request is refused.

The simulated successful action becomes `applied`; observing a known action returns its state with the time of the current observation. Tests inject failures and pending or unknown responses at the provider boundary. A lost-response test commits the simulated action and discards its response, then observes it; no public fault configuration is introduced.

## Storage

Simulation state records action identity, target and outcome. A failed read, malformed persisted state or failed write cannot be treated as success. Independent targets must not overwrite each other; concurrent writes serialize or refuse without lost effects. Separate provider processes must see previously committed disk state.
