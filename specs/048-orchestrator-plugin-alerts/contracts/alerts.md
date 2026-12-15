# Alerts contract

The authoritative version 1 request and response schemas and process envelope are in the foundation PR. On the inspected 2026-12-12 snapshot, `send` carries `alertId`, `message`, `operationId`; `observe` carries `alertId`, `operationId`; both return the identifiers, a state and `observedAt`.

An identical replay cannot add another effect. The Orchestrator derives every send's operation ID with `alertOperationId(alertId, alertMessageDigest(message))`: the adapter hashes the UTF-8 bytes of the JSON string with SHA-256, and the pure domain encodes the alert and digest in a versioned JSON array. Replaying facts applies the same functions. A different message uses a different operation ID, so observing the original operation cannot confirm it. Callers must not invent operation IDs or pair a digest with another message. A conflicting replay fails without changing the original effect; the host holds. Unknown operations yield `unknown`. A dispatched effect with an unknown outcome is reconciled by observation, not retried blindly. The later launch implementation owns retry policy. Providers receive deterministic UTC time via declared non-secret `ALERTS_TIME`, and the disk directory via `ALERTS_PATH`.

The foundation protocol is still changing; verify these assumptions against its final PR before implementing.
