# Research: feature flags

## Foundation

Decision: use the foundation's `flags` version 1 schemas, process host and `pluginConformance` kit, and add flag-specific behavior tests shared by all three providers.

Rationale: foundation commit `e1e3eda` requires flag, environment, percentage and operation ID for `set`; `observe` requires flag, environment and operation ID. Responses include all identifiers, percentage, state and observed time. The host invokes a new process per request, validates responses and returns a hold for uncertain effects.

Alternatives: independent formats would break interchangeability; using only the generic kit would not verify state, reconciliation or isolation between flags.

## Legacy

Decision: reuse behavioral lessons, not the legacy contract. The feature-flag contract tests of an earlier internal prototype cover read-back, independent flags and operation reuse. Its contract adds integer-only percentages and more operations, which are not in the foundation.

Alternative: copy the legacy suite or restrict percentages; rejected because this would change the version 1 contract and expand scope.

## State and concurrency

Decision: store simulated state outside the workspace across process restarts, serialize writes, and return unknown for missing or superseded operations. An operation ID cannot change its original target or percentage. Validate the real on-disk protocol with concurrent and interrupted-operation tests.

Alternative: keep only the percentage or rely on in-process memory. Neither survives the foundation's fresh process per invocation or proves an uncertain operation.
