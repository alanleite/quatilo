# Implementation Plan: Orchestrator deploy provider

**Git Branch**: `047-orchestrator-plugin-deploy` | **Date**: 2026-12-12 | **Spec**: [spec.md](spec.md)

## Summary

Build only the Deploy capability on the foundation PR. Three simulated providers implement the same version 1 contract: a persistent disk simulation, a network-free external-service mock, and an in-memory fake. A single capability-specific contract suite builds on the foundation's generic `pluginConformance` and runs on all three. The Orchestrator owns the contract and decisions; providers only perform and report effects. Launch facts, notifications and replay remain in the later launch PR.

## Technical Context

- **Language/runtime**: TypeScript and Bun, as already decided.
- **Dependencies**: Foundation contracts, host and conformance kit; existing Bun and Zod. No new vendor, network or token.
- **Storage**: A dedicated simulation state directory outside the read-only workspace. State must survive new provider processes. Never write workspace configuration.
- **Testing**: Fast contract on fake and mock; real-disk adapter contract in integration; foundation host process tests for uncertain and invalid outputs. Use injected time and identifiers; no hidden randomness in decisions.
- **Critical invariants**: CI-001 deliberately break response validation/hold and prove its test fails; CI-002 deliberately break deduplication or target matching and prove its test fails; restore the implementation afterward. The launch PR owns retry policy.
- **Platforms**: Bun on macOS/Linux. Synthetic single-machine simulation, not a production deployment backend.
- **Budgets**: `check:fast` <60 s and `check` <480 s; also run `test:integration`.
- **Limit**: Foundation PR #85 is the base at `96b49e4`; revalidate names and behavior if it changes.

## Constitution Check

Before and after design:

- I: Pass; configured provider does not hard-code a company's lifecycle.
- II: Pass; no provider approves or decides rollout.
- III: Pass; this feature neither executes plans nor changes approvals; later launch writes facts.
- IV: Pass; deterministic failures hold/refuse, unknown effects are reconciled, with mutation-sensitive invariant tests.
- V: Pass; explicit rollback target and observed outcome, not assumed recovery.
- VI: Not applicable to agent sessions; trusted plugin processes are not filesystem/network sandboxes.
- VII: Pass; no vendor binding or real network, same contract for independent implementations.
- VIII: Pass; identify fake, mock and real-disk simulation as such and present separate evidence.
- IX: Pass; reuse foundation host and kit, no cross-capability dependency or new technology.

The Orchestrator owns launch decisions and capability dispatch. Provider code only records and reports its own simulated deploy effects. Existing foundation architecture changes are a delegated proposal, not a claim that main already has them.

## Project Structure

```text
packages/deploy-plugin/src/domain/           pure deploy state transition and identity rules
packages/deploy-plugin/src/ports.ts          DeployStore persistence port
packages/deploy-plugin/src/adapters/         disk simulation and offline service mock client
packages/deploy-plugin/src/testing/          deploy fake and common deploy contract suite
packages/deploy-plugin/test/                 fake suite and pure transition tests
packages/deploy-plugin/test/integration/     disk and mock adapter contract tests
packages/deploy-mock/src/main.ts             installable mock provider entry
apps/orchestrator/test/                      host safety tests
apps/orchestrator/test/integration/          installed provider process tests
packages/contracts/src/testing/              reuse foundation generic pluginConformance
docs/architecture/orchestrator.md            deploy capability design, if not already covered by base
docs/status/build.md                          actual implementation and limits
specs/047-orchestrator-plugin-deploy/         spec, research, design, tasks and evidence
```

The two provider packages expose separate manifests and entries. The mock uses an independently implemented local service with its own persisted records, not the disk provider's transitions or storage and not a network connection. `DeployStore` is declared in `packages/deploy-plugin/src/ports.ts`; its disk adapter, fake, shared suite and fast/integration contract tests follow the package layout. The existing `CapabilityPlugins` port remains the Orchestrator boundary.

The disk adapter must serialize competing processes or safely refuse them, atomically replace complete state, and fail closed on unreadable/corrupt state. Do not claim crash durability or concurrency correctness from rename alone. Inject timestamps at the provider boundary; integration tests explicitly drive the clock.

## Complexity Tracking

No constitutional exception proposed. The additional simulation and mock are explicitly required; no claim of real-vendor compatibility.
