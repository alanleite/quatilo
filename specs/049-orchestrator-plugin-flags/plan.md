# Implementation Plan: Orchestrator feature flags

**Branch**: `049-orchestrator-plugin-flags` | **Date**: 2026-12-12 | **Spec**: [spec.md](spec.md)

## Summary

Build independent flag providers against the foundation's version 1 contract. A disk simulator, an offline mock of a service and an in-memory fake share one behavioral conformance suite layered on the foundation's generic kit. Effects are observed and reconciled, not interpreted as rollout decisions by a provider. The PR is based only on foundation PR #85.

## Technical Context

**Language/runtime**: TypeScript and Bun, already decided.
**Dependencies**: Existing `@quatilo/contracts`, Bun and existing repository dependencies; no new vendor.
**Storage**: Provider simulation data outside the read-only workspace; in-memory fake. The offline service mock must survive separate provider invocations.
**Testing**: Bun fast tests for fake and pure decisions; real disk and separate process adapters in integration tests. One flag suite exercises every implementation and invokes the base kit; failure cases go through the actual host.
**Critical invariants**: CI-001 mutates `interpretPlugin` in a temporary copy to accept a mismatched response; the host failure test must fail. CI-002 mutates each provider transition in a temporary copy to apply a repeated identifier again; the focused replay test must fail. Each proof first runs the unchanged focused test and removes its copies in `finally`.
**Platform**: macOS and Linux with Bun.
**Constraints**: No network, tokens, real vendor, classes or dependency on another capability; `check:fast` below 60 seconds and `check` below 480 seconds.
**Clock/IDs**: Observation time comes from an injected clock at the provider edge; operation identifiers come from callers, never randomness in the domain.

## Constitution Check

- I: Pass; company selects providers and rollout is not fixed by them.
- II: Pass; providers do not approve or choose rollout decisions.
- III: Pass; no change to plan approval or dispatch.
- IV: Pass; failure, staleness and ambiguity hold; deterministic tests validate this without production metrics.
- V: Pass; operation identifiers and observation support reconciliation before any retry.
- VI: Not applicable to providers as agent sessions; the base's process isolation is not a filesystem or network sandbox.
- VII: Pass; the provider interface is vendor-neutral; only local simulations are claimed.
- VIII: Pass; distinguish real-process and synthetic evidence; no complete launch claimed.
- IX: Pass; reuse the base host and contracts. Three providers are explicitly required; no further framework is introduced.

Orchestrator owns safety interpretation; providers implement only the flag mechanism. No new cross-cutting technology is selected. These assessments remain valid after design; the version 1 schemas in foundation commit `e1e3eda` match the contract.

## Project Structure

```text
packages/contracts/src/testing/               reusable flag capability suite alongside base kit
apps/orchestrator/src/domain/                existing base result interpretation, changed only if required
apps/orchestrator/test/                       host safety and fake conformance tests
apps/orchestrator/test/integration/           process, disk and offline mock conformance tests
packages/<flag-provider>/                    standalone installable providers, exact names chosen at implementation
docs/architecture/orchestrator.md            flag capability design, no progress
docs/status/build.md                         delivered scope
specs/049-orchestrator-plugin-flags/         design, contracts and evidence
```

**Ports**: Reuse the base `CapabilityPlugins` port, adapter, fake and host contract suite. Provider implementations expose the existing public plugin protocol, not an Orchestrator domain import. If a separate storage port is necessary, it must have a function-record type, real disk adapter, fake and the same contract suite run on each as `docs/architecture/code.md` requires; no such port is preemptively required.

**Provider design**: Keep disk and mock independent enough to exercise the same public behavior, without building networking. Put the shared pure flag transition in the provider package's `src/domain/`, and compose adapters at `src/main.ts`; the mock is an independent service simulation and follows the same layers. Each provider declares a state-folder variable, pointing tests at separate temporary folders outside the workspace. Store operation records with the flag's current operation atomically. An exclusive lock or another demonstrably safe serialization mechanism prevents concurrent lost updates; lock contention, interrupted writes and invalid state fail closed. Do not delete a lock merely because it seems old: recovery must not allow two writers. A lock left by a crash holds until an operator safely clears it. The mock service is local and stateful across the foundation's process-per-call boundary. Observation confirms an operation only while it is current, and provides a fresh observation timestamp rather than a stored write timestamp.

**Structure decision**: Preserve the foundation's entrypoint and installed-workspace loading model. Source layouts must satisfy `docs/architecture/code.md`, including the existing import rules.

## Complexity Tracking

No constitution violation proposed. Concurrency control and persistence are required because operations run in separate processes and uncertainty must not become success.
