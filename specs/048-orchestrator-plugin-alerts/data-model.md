# Data model: Alerts providers

## Alert operation

- `alertId`: nonempty stable alert identity, as required by foundation.
- `operationId`: nonempty stable identity for one send, as required by foundation.
- `message`: nonempty content bound to that operation, as required by foundation.
- An identical operation is replay-safe; reuse with different alert or message fails without a second send or changing the original. A distinct operation ID is a distinct send.

## Observation

- Both identifiers match the request; state is `pending`, `sent`, `failed`, or `unknown`.
- `observedAt` is an ISO UTC time supplied through `ALERTS_TIME`; freshness uses the host's Clock after the response and the caller's maximum age, inclusive at the boundary, with future times rejected.
- Missing operation yields `unknown`; only fresh matching `sent` is confirmation.
- Disk state must survive provider recreation. Disk errors and corrupted records do not become confirmation.
