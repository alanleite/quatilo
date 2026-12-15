# Implementation Plan: Orchestrator experiment providers

**Git Branch**: `051-orchestrator-plugin-experiments` | **Feature Directory**: `specs/051-orchestrator-plugin-experiments` | **Date**: 2026-12-12 | **Spec**: [spec.md](spec.md)

## Summary

Build an experiment capability on the 045 foundation, independently of other capabilities: configure and reconcile operations, deterministic subject assignment, and observation. A disk-backed simulator, a network-free external-service mock and a memory fake execute one conformance suite.

## Technical Context

**Language/Version**: TypeScript and Bun as decided in `docs/architecture/decisions.md`.

**Primary Dependencies**: Existing `@quatilo/contracts` and the 045 host and kit; no new dependency planned.

**Storage**: Simulator data in a configured directory outside the read-only company workspace; isolated temporary directories in tests. Do not overwrite user data.

**Testing**: Synthetic Bun tests, real disk and child-process integration tests. No network or real tokens. `bun run check:fast` below 60 seconds, `bun run check` below 480 seconds, and `bun run test:integration`.

**Critical invariants**: CI-001: exercise each hostile response through the host and mutate the safety check to demonstrate test failure. CI-002: simulate an applied-but-lost response and identifier conflict, then mutate reconciliation protection to demonstrate test failure. Restore after each mutation.

**Target Platform**: Company-operated Bun host on macOS or Linux.

**Project Type**: Orchestrator provider and public contract suite.

**Performance Goals**: Existing deterministic check budgets; no unverified throughput target.

**Constraints**: No other capability dependency, no real service, tokens or network; no classes; no claims of filesystem or network confinement.

**Scale/Scope**: Equal allocation, stable ordered names, no metrics or launch policy.

## Constitution Check

- I: Pass. Experiment names and variants are company-selected.
- II: Pass. Providers make no approval or launch decisions.
- III: Pass. This does not dispatch approved work; later launch work records facts.
- IV: Exception pending the maintainer's decision: the caller's unresolved-operation history is not durably recorded by this capability before dispatch (T022).
- V: Pass subject to CI-002 reconciliation proof; unknown effects are not blindly retried.
- VI: Not applicable to agent sessions. Provider process isolation is not a filesystem or network sandbox.
- VII: Pass. Contract suite exercises independent simulations, not a real vendor.
- VIII: Pass if simulation and unverified production claims are distinguished.
- IX: Pass. Reuse foundation host and kit; no network, metrics or new framework.

Ownership: the Orchestrator owns interpretation and policy; provider packages simulate mechanisms. Studio remains unchanged. These assessments hold after design, conditional on the foundation's proposed scripts-to-plugins architecture amendment and final contract.

## Project Structure

```text
packages/contracts/src/domain/capabilities.ts       # experiment validation and assignment configuration identity
packages/contracts/src/testing/                     # shared kit and experiment conformance suite
apps/orchestrator/src/domain/capability-plugins.ts  # foundation result interpretation as needed
apps/orchestrator/src/ports.ts                      # foundation host port
apps/orchestrator/src/testing/                      # host fake and host suite
apps/orchestrator/test/                             # domain and fake tests
apps/orchestrator/test/integration/                 # host/process and disk integration tests
apps/orchestrator/src/adapters/experiment-*.ts       # disk and mock providers, protocol entrypoints
apps/orchestrator/src/domain/experiment-*.ts         # simulation and pre-dispatch guard
scripts/build-experiment-plugins.ts                  # build installable packages
specs/051-orchestrator-plugin-experiments/         # feature artifacts
docs/                                               # affected architecture, product and status pages
```

**Ports**: Reuse the foundation `CapabilityPlugins` port, its host adapter, fake and common suite; do not bypass it. The `ExperimentSimulator` port has disk and mock adapters, a memory fake, and a suite in `packages/contracts/src/testing/experiment-simulator.contract.ts`, run against all three.

**Structure Decision**: Keep domain decisions pure and pass time and identifiers as inputs. Provider-specific mechanisms stay behind the host boundary. Extend assignment requests with independently known ordered variants and require responses to match them; validate membership against that same input. The caller supplies unresolved operation state to a pure guard before configuring an experiment; unknown or pending effects hold all further configuration until reconciliation. Test this boundary without depending on another capability.

## Complexity Tracking

T022 records the constitution IV exception pending the maintainer's decision:
the later launch controller must durably record and recover unresolved effects.
The guard refuses unknown history but cannot verify a caller's claim that its
history is complete.
