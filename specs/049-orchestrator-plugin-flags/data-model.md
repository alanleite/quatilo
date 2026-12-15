# Data model: feature flags

The foundation defines version 1 wire validation; this document does not redefine or narrow its constraints.

## Flag

- `flag`: nonempty stable company-selected name.
- `environment`: nonempty scope; together with `flag` identifies the current simulated exposure.
- `percentage`: finite number in the inclusive range 0–100, including fractions.
- `currentOperationId`: the operation currently reflected in the exposure.

## Operation

- `operationId`: nonempty caller-supplied identifier, unique within the provider's state.
- `flag`, `environment`, `percentage`: immutable original request.
- Applied operation and current flag state are persisted as one consistent transition. An identical replay does not apply a second effect: it reports `applied` only while current and `unknown` when superseded. An ID reused with different input never changes state or reports success.
- A known operation observed while current may be `applied`; absent, conflicting or superseded operations are `unknown`. An observation must never invent an applied state.
- `observedAt`: timestamp of the observation from the provider's injected clock, not the original write time.

Corrupt, unreadable or incomplete storage, interrupted writes and lock contention cannot become a successful observation or write. A provider process restart retains disk and mock state; the fake retains state only during its lifetime.
