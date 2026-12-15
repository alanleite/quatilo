# Flags contract

The foundation's [version 1 capability contracts](../../045-orchestrator-plugins-base/contracts/capabilities.md) and executable schemas govern the wire format.

`set` carries `flag`, `environment`, `percentage` and `operationId`. `observe` carries `flag`, `environment` and `operationId`. Responses contain the same target and operation, a percentage, `state` and `observedAt`.

The same suite must exercise set and later observe, boundaries and fractions, isolation by flag and environment, identical ID replay including after supersession, conflicting ID reuse, absent and superseded operations, wrong flag or environment, and fresh observation timestamps. An identical replay of a superseded operation reports `unknown` and does not change the exposure. It runs on fake, disk simulator and mock and invokes the foundation's generic kit. Process-level tests also verify persistence across invocations.

An `applied` response is valid only for the current operation; the host checks identity, freshness, and requested percentage for effects. A subsequent consumer reconciling an operation must compare the observation with the original requested percentage before treating it as confirmed. Any mismatch, failed or unknown state, missing response, timeout, malformed response or stale time holds or refuses.
