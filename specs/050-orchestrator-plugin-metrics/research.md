# Research: Metrics provider

## Decision: Explicit scenarios

The base's `packages/contracts/src/domain/capabilities.ts` describes a single finite value for an exact metric, service, environment and window. Use explicit observations, with simulated availability and no interpolation or implicit zero. The alternative, synthetic sample aggregation, would add a new analytics engine not required by that contract.

## Decision: Keep uncertain outcomes outside successful observations

The base `interpretPlugin` maps malformed, stale and future observations to holds. Its metrics response has no unknown state: absent, delayed and unknown scenarios fail without returning a valid value, which the host maps to `hold` / `failed`. Exercise the actual host and preserve its closed reason codes.

## Decision: One suite for all three

The base exports `pluginConformance` in `packages/contracts/src/testing/index.ts`, testing envelope and identity; add a metrics-specific shared suite and invoke the generic kit for every fixture. The metrics suite of an earlier internal prototype is useful evidence for no-data and clock handling but implements a wider, incompatible aggregation contract and is not copied.

## Decision: Workspace remains read-only

The constitution and `docs/architecture/decisions.md` put changing state outside the workspace. Supply an explicit separate simulation data folder, not credentials, and inject simulated time. Real filesystem and process behavior belong in integration tests.
