# Capability contracts, version 1

The host carries JSON requests and responses. Each package advertises exactly one of `deploy`, `flags`, `experiments`, `metrics`, `alerts` and version `1`. Names identifying flags and metrics are stable strings chosen by the company. Times are UTC ISO 8601 strings. Effect requests carry an operation id; responses are observations, never rollout decisions.

| Capability | Operations | Request data | Successful response data |
| ---------- | ---------- | ------------ | ------------------------ |
| deploy | `deploy`, `rollback`, `observe` | service, environment, version; effects and reconciliation observations also operation id | service, environment, version, operation id, state (`pending`, `applied`, `failed`, `unknown`), observedAt |
| flags | `set`, `observe` | flag, environment and operation id; set also percentage 0–100 | flag, environment, operation id, percentage 0–100, state, observedAt |
| experiments | `configure`, `assign`, `observe` | experiment; configure includes variants and operation id; assign includes stable subject; observe includes operation id | experiment, state and observedAt; assignment includes subject and variant; configure and observe include operation id and variants |
| metrics | `observe` | metric, service, environment, window start and end | metric, service, environment, window start and end, finite value, source, observedAt |
| alerts | `send`, `observe` | alert id and operation id; send includes message | alert id, operation id, state (`pending`, `sent`, `failed`, `unknown`), observedAt |

The base supplies strict executable request and response schemas, the common envelope, process protocol and generic conformance tests. Each capability PR supplies implementations and a shared suite without importing another capability. A result without valid required fields is a hold. The host reads its injected Clock after the provider returns and passes that time with the caller's maximum age to the pure freshness check. Absence, timestamps after that post-response time, stale or unknown states hold; a failed effect is not success and an unknown effect is observed before retrying.

Every response must match all target identifiers and scope supplied in the request, including environment, metric window and operation id when supplied; mismatch is a hold. For every effect, observation accepts its operation id and answers the observed outcome or `unknown`, so a timeout is never treated as proof that an effect did not happen. A hold on an effect carries `effectMayHaveHappened: true`; no retry is permitted without reconciliation.

A successful effect must also report the requested percentage or variants; a different value holds. A request rejected before the provider runs is a `refuse` with `effectMayHaveHappened: false`; a failure after an effect was dispatched is a `hold` with `effectMayHaveHappened: true`. The closed reason codes are `invalid-request`, `not-configured`, `timeout`, `invalid-response`, `failed`, `unknown` and `stale`. No provider text is used as a reason.

## Process protocol

The installed package declares an entrypoint and manifest with capability, version and variable names; its variable list must match the workspace declaration. The host starts the entrypoint with Bun's absolute executable path and automatic `.env` loading disabled, sends one JSON request on standard input, closes it, and expects one JSON response on standard output before the deadline. Diagnostics go to standard error and are discarded; neither raw output nor provider-supplied error text is propagated. The startup manifest operation runs under the same rules as every operation. Requests and responses contain `capability`, `version`, `operation` and `data`; every response repeats and matches capability, version and operation. An invalid envelope, extra keys, failure exit, timeout or absent response returns a fixed reason code. Only declared variable names and values enter the child environment; no base variables are inherited.
