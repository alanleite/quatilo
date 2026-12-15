# Metrics capability contract

The foundation's `specs/045-orchestrator-plugins-base/contracts/capabilities.md` and executable version 1 schemas are authoritative.

`metrics.observe` takes metric, service, environment, windowStart and windowEnd. The response echoes all five, and adds a finite value, nonempty source and observedAt. The host validates both envelopes and data and refuses an empty or reversed window before dispatch.

Scenarios use exact request identity and an injected time: before `availableAt`, no successful observation; at or after it, the explicit observation is returned. Duplicate scenario identity is invalid. A valid observation with value zero is distinct from absent data. The host checks freshness against its post-response Clock and caller's maximum age, including rejecting future times.

For the disk simulator, declared variable `METRICS_SCENARIO_FILE` names a scenario file outside the workspace, including simulated time. The plugin reads but never writes it. The packaged mock receives its fixture and simulated time as declared environment variables; the fake receives them as function parameters. A new mock process receives updated test variables when time advances. Provider availability time and the host's evaluation Clock are independent.

A missing or unreadable file, missing or delayed scenario, or explicitly unknown fixture fails the provider call without a valid response; the host maps it to `hold` / `failed`. Provider error likewise holds as `failed`, timeout as `timeout`, malformed or mismatched response as `invalid-response`, and stale or future observations as `stale`. Invalid windows return `refuse` / `invalid-request`. No provider error text is exposed. Timeout, malformed and mismatched output are exercised by a separate test-only fault-injecting plugin; they are not scenario outcomes.

The common suite exercises all three providers with the same fixtures and calls the generic conformance kit. Separate host tests cover timeout, provider failure, missing and unknown data, malformed and mismatched response, freshness, wrong version, missing package and declared environment isolation. No provider chooses advance, hold, rollback or notification.
