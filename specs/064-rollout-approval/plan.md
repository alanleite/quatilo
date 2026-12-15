# Implementation Plan: Approved rollout before merge

**Git Branch**: `064-rollout-approval` | **Feature Directory**: `specs/064-rollout-approval` | **Date**: 2026-12-14 | **Spec**: [spec.md](spec.md)

## Summary

Studio validates and approves the spec and rollout files in one immutable version of a workspace-selected step. The Orchestrator freezes that identity, rechecks it at dispatch and before each merge, and requires fresh, matching existence observations from the selected plugins. It persists evidence before asking the code host to merge. An external merge without matching prior evidence stays pending in Studio, with no launch. Calling a person means recording a pending request with its reason for people holding the relevant role, visible on the artifact and in the needs-me filter; no external notification is required. The company controls manual merging through its code-host rules. Existing executions remain unchanged.

No controller, deployment or flag effect runs in this slice. A completed, fully merged run atomically records one launch-admission intent keyed by execution run ID, with its frozen identity and merged pull requests; no provider is called. The later controller consumes that intent idempotently. See [research](research.md), [data model](data-model.md), [contracts](contracts/rollout.md) and [quickstart](quickstart.md).

## Technical Context

**Language/Version**: TypeScript and Bun.

**Dependencies**: Existing Zod, Bun and workspace packages; no new dependency or vendor.

**Storage**: Existing PostgreSQL content store, immutable facts and execution-run JSON projection. Extend strict readers compatibly; do not change the frozen baseline or discard stored data.

**Testing**: Bun synthetic domain and application tests with fakes, and shared port contract suites against fakes and disposable PostgreSQL or local stand-ins. Run the affected integration suites before opening the PR. The merge queue runs the full integration suite once on the rebased head before merge, under `/private/tmp/quatilo-integration.lock`. No real vendor, GitHub, model provider, Quatilo Prod or a pilot company's installation.

**Critical invariants**: CI-001 is guarded by approval and dispatch/merge tests that fail on a missing, mismatched or stale pair. CI-002 is guarded by a merge test that fails on `absent`, unknown, invalid or stale evidence and a test discarding a result from a changed run. Deliberately disable each guard, observe its focused test fail, restore it and record the commands and results.

**Target Platform**: Existing Studio, Studio Web and Orchestrator on Bun and company-controlled infrastructure.

**Project Type**: Cross-component workspace contract, approval and merge gate.

**Performance Goals**: Preserve the repository's 60-second `check:fast` and 480-second `check` and integration budgets; no new throughput claim.

**Constraints**: Plugins are trusted workspace-selected processes, not sandboxes. Content is read and verified by hash, and no public Studio API response exposes hashes. Provider calls and code-host effects run outside the run lock. The code host is not transactionally coupled to plugins or Studio: record precisely what was verified and do not claim an atomic external snapshot.

**Scale/Scope**: One service and environment per definition, one flag, two variants, one product metric and one or more protection metrics; multiple named metrics and pull requests are checked. One execution run can produce no launch effect in this slice.

## Constitution Check

- I. **Pass**: Flow and execution opt in through workspace configuration; no company-specific flow name or process is coded.
- II. **Pass**: Studio alone records people’s approvals on the immutable selected version; an agent never approves.
- III. **Pass**: The Orchestrator freezes and revalidates the approved identity before dispatch and every merge decision.
- IV. **Pass**: Missing, stale, invalid, unknown or wrong-resource observations block the effect and call a person through a role-visible pending request with its reason; deterministic tests include failures, lost answers and interruption.
- V. **Pass**: No launch effects run here; merges are recorded before requesting them and uncertain outcomes are reconciled.
- VI. **Pass**: Runner isolation and credentials are unchanged; plugin inputs, facts and public reasons contain no secrets.
- VII. **Pass**: Studio's API remains the boundary for its reference client and the provider contracts remain vendor-neutral.
- VIII. **Pass**: Label simulation, external-effect race limits and unverified real providers; prove acceptance with actual tests.
- IX. **Pass**: Reuse existing content, fact, run and capability boundaries; the additional file viewer and pending state are required for inspectable approval and a visible hold.

Ownership: `packages/contracts` defines the shared versioned document and facts; Studio validates and records approvals; Studio Web reads through the API; the Orchestrator owns execution identity, merge evidence and decisions. The Runner remains generic. Rechecked after design: pass, subject to the named tests and review.

## Project Structure

- `packages/contracts/src/domain/`, `src/index.ts`, `schemas/` and `test/`: rollout document and compatible fact contracts.
- `apps/studio/src/domain/` and `src/app/`: opt-in step, verified files and approval; `src/adapters/`, `src/testing/`, and `test/` only as their contracts require.
- `apps/studio-web/src/domain/`, `src/ports.ts`, `src/adapters/`, `src/testing/` and `test/`: authenticated version-file viewer and pending execution display.
- `apps/orchestrator/src/domain/`, `src/app/`, `src/ports.ts`, `src/adapters/`, `src/testing/` and `test/`: selected version, persisted identity, code-host discovery, provider evidence, safe pending and merge handling.
- `examples/workspace/`: flow, execution and skills demonstrate the explicit selection without a real vendor.
- `docs/architecture/`, `docs/product/`, `docs/status/` and affected `specs/007-studio/contracts/`, `specs/008-studio-web/contracts/`, `specs/016-orchestrator/contracts/`: update only what changes; progress belongs in Status. Review every changed site page and affected Web screen visually.

**Ports**: Reuse ContentStore, Facts, OrchestratorStore, Workspace and CodeHost; extend the CodeHost discovery contract only if required to identify a pull request that merged before the first watcher observation. Extend CapabilityPlugins for a non-secret, reload-safe configuration generation and StudioApi for authenticated file reads. Each changed port has its adapter, fake, common contract suite, fast contract test and integration contract test. No component calls another directly.

**Structure Decision**: Keep decisions pure in each `src/domain/`, I/O in the existing adapters, and transactions in the application layer. Persist the frozen identity and each checked merge intent with its PR/head before calling the host. Compare freshly reconstructed approval, the run revision, the active plugin generation and evidence freshness under the run lock. Distinguish a recorded uncertain merge from an unrelated external merge; never turn a check made after an external merge into prior evidence.

## Complexity Tracking

No new component, cross-cutting dependency or constitution exception. The shared document contract and the existing ports' matching fakes are required for Studio and the Orchestrator to agree on the approved bytes.
