# Plan: Runner external providers

## Technical context

Runner uses TypeScript, Bun and the existing AgentSession, Clock and RunEvents ports.
OpenCode 2.4.5 exposes an external integration connection and a model catalog. The
known external integration is `claude-agent`, identified by its provider ID;
other providers retain their current behavior. The local image supplies the
integration and reads its credentials from the Runner's mounted credential folder.
This is the only external integration proven by the earlier proof of concept;
the public request remains provider-neutral and further integrations need evidence.

## Constitution check

Runner owns session execution, uses no new dependency, keeps secrets out of
contracts and records, and remains vendor-neutral at its boundaries. The change
uses deterministic tests for behavior and failure paths; no new integration test
or paid call is added. The approved Runner and Decisions pages describe the design.

## Design

Extend AgentSession with single-attempt operations to connect the known external
integration and read model readiness. The OpenCode adapter calls the existing
HTTP routes; its in-memory fake scripts connection and catalog responses. A pure
domain decision takes the connection state, result and time and chooses the next
effect; `run-step.ts` performs effects using AgentSession, Clock and Containers.
Retry a not-yet-registered connection until it succeeds or the remaining run
timeout ends; connect only once per integration per run after success, including
when primary and fallback share it. Poll for the exact provider/model without
reconnecting. If a connection's outcome is unknown, poll for the model rather
than repeat the connection blindly. Each request is abortable by cancellation and bounded by the
remaining timeout. Perform preparation before primary session creation and before
fallback switching. Other providers take the existing path.

Report connection or model readiness failure as a distinct diagnostic, with
no provider error body or secrets. This changes `packages/contracts` and its
exported schemas. On cancellation or timeout use the existing result, cleanup
and stopping rules. The shared AgentSession contract must still run on both
implementations; new fake-based behavior tests cannot prove the external HTTP
adapter. Adding a real-infrastructure integration test is excluded by the
request, so that adapter remains unverified until separately tested against an
image providing the integration.

## Validation

Use fast fake-based Runner tests for delayed appearance, primary and fallback,
refusal, missing model, a hanging call, cancellation and deadline, redaction,
and unchanged API-key paths.
Prove CI-001 by deliberately breaking the cancellation guard and restoring it.
Run `bun run check:fast` and `bun run docs:check`; review changed site pages.
The full `bun run check` remains the local gate before merge, not a prerequisite
for opening this PR, as requested.
