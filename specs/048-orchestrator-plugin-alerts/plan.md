# Implementation Plan: Orchestrator alerts provider

**Branch**: `048-orchestrator-plugin-alerts` | **Spec**: [spec.md](spec.md) | **Date**: 2026-12-12

## Summary

Build three alerts providers on the foundation only. The disk provider simulates persistent sends, the local service mock simulates a remote boundary without networking, and the memory fake supports fast tests. The same alerts suite and the foundation kit run against each. The host owns validation, timeout, freshness and safe results; the provider never decides launch policy.

## Technical Context

TypeScript, Bun, existing Zod and the public foundation contract. No dependency, tokens or real service. Providers receive the simulated observation time through a declared non-secret `ALERTS_TIME` environment variable; tests set it explicitly. Isolated tests use temporary disk. The PR targets `045-orchestrator-plugins-base`, not main.

The alert operation ID is the pure domain function `alertOperationId`, given an alert ID and a digest; the edge function `alertMessageDigest` hashes the UTF-8 JSON representation of the message with SHA-256. The launch caller must invoke both functions on every send and replay and use the resulting ID to observe. The host does not enforce this for arbitrary requests.

The current foundation schemas require `alertId`, `operationId`, `message` for send and both identifiers for observe, with states `pending`, `sent`, `failed`, `unknown` and `observedAt`. The base kit currently checks envelope, schema and matching identifiers, not complete alert semantics: extend it or compose it with one alert suite, not three divergent suites. Detect and communicate any necessary foundation change rather than silently relying on an incompatible schema.

## Constitution Check

I: company chooses providers; II–III: no approval or launch decisions delegated; IV: fail closed and test mutations; V: reconcile unknown effects, no blind repeats; VI: not an agent session, no network/filesystem isolation claim; VII: no vendor; VIII: distinguish simulations from real delivery; IX: use existing host and one suite. No exception proposed. Recheck after design against the final base.

## Project Structure

- `packages/contracts/src/testing/`: reusable alerts suite alongside the foundation kit, if its published boundary supports this without importing an app.
- `apps/orchestrator/src/testing/`: memory fake and fast contract test; reuse the existing `CapabilityPlugins` port.
- Provider packages and their entrypoints: choose the foundation's final package convention on rebase; do not import providers into domain or application. Disk and local service mock have independent state and use the existing process protocol.
- `apps/orchestrator/test/integration/`: run the same suite through actual child processes and real temporary disk; `apps/orchestrator/test/` covers the fake and pure interpretation.
- `docs/architecture/orchestrator.md`, `docs/product/` as needed and `docs/status/build.md`: update only what this change makes outdated; visually review changed site pages.

## Safety and Verification

The host must distinguish pre-dispatch refusal from uncertain dispatched effect. A duplicate operation with identical payload returns the existing observation; conflicting reuse fails and preserves the original. Unknown operation reports `unknown`, never `sent`. Use operation-id hashes and exclusive creation; a partially written or corrupt record holds, including across restart. The host checks freshness using its Clock after the response and the caller's `maxAgeMs`: future timestamps hold, and the age boundary is inclusive. Observation uses the currently configured simulated time. Fault injection belongs to test wrappers, not message contents. Cover missing, timeout, error, stale/future/unknown, malformed, identity mismatch, startup missing package/version, and host environment scoping. Prove CI-001 and CI-002 by mutation. Verify `check:fast` <60s, `check` <480s and integration; model review at analyze and after converge per project skill. Capture every changed site page. The later launch PR owns persisted facts, retry policy and notification.

## Complexity Tracking

No new cross-cutting technology or constitution exception proposed. Three implementations are required by the goal; no general-purpose messaging framework.
