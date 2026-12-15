# Implementation Plan: Launch capability evidence

**Git Branch**: `059-real-launch` | **Feature Directory**: `specs/059-real-launch` | **Date**: 2026-12-14 | **Spec**: [spec.md](spec.md)

## Summary

PR 1 is too large to review as a single change: it crosses provider contracts, five simulated providers, merge admission, a persistent concurrent scheduler, Studio's authorization and web UI, and a real-component demonstration. Split it into independently reviewable, stacked PRs, without activating incomplete launch behavior:

1. **059, this PR**: capability contracts, provider simulations and host validation for resource existence, fixed experiment allocation and flag targeting, group observations, sample counts and anomaly evidence. No launch activation.
2. Approved spec/rollout files, opt-in, frozen hashes, pre-merge existence checks and idempotent launch admission after all required merges; no provider effect before controller is ready.
3. Long-lived controller, area FIFO, scheduled checks, protected actions, person request/decision API and web UI; complete isolated end-to-end demonstration.
4. The separately requested PR 2: final A/B product results and comparison.

Each later slice gets a new feature branch, full Spec Kit and its own review/check gates. Later PRs target the preceding branch until the stack is integrated; no PR is merged by the agent. The first slice is independently demonstrable through provider contract tests; it must preserve existing simulation behavior.

## Technical Context

**Language/Version**: TypeScript and Bun.

**Dependencies**: Existing Zod, Bun and workspace packages only.

**Storage**: Existing simulator stores and scenario files; no shared production state or new deployment.

**Testing**: Fast domain, host and provider contract tests; real disk adapter contract suites in integration; `bun run check:fast`, `bun run check`, queued integration through `/private/tmp/quatilo-integration.lock`. No live model, real vendor or supplied database.

**Critical invariants**: CI-001 is guarded by tests rejecting wrong group/window and evidence absent, insufficient or unconfirmed; CI-002 is guarded by host/provider tests rejecting mismatched configuration. For each, deliberately break the validation, run its focused test to observe failure, and restore it.

**Target Platform**: Quatilo on Bun, its workspace capability subprocesses and the existing local simulated providers.

**Project Type**: Contract and plugin-host/provider simulation change.

**Performance Goals**: Preserve existing `check:fast` and `check` time budgets; no throughput target added.

**Constraints**: Preserve existing calls and saved simulator state; unknown is not success; simulated targeting is not app-side evaluation; no external access or credentials.

**Scale/Scope**: Provider-boundary foundation only. The launch controller is not enabled.

## Constitution Check

- I: Pass. The workspace selects provider implementations and the caller supplies policy; no company lifecycle is hard-coded.
- II: Pass. This slice creates no approvals or human decisions.
- III: Pass. It neither starts execution nor launch; future slices enforce approved hashes.
- IV: Pass. Missing, invalid and unknown evidence is refused; deterministic negative-path tests.
- V: Pass. New observations do not authorize effects by themselves; effect identity remains reconcilable.
- VI: Pass. No change to agent isolation or credentials.
- VII: Pass. Capability contracts remain vendor-neutral and no real provider is introduced.
- VIII: Pass. Explicitly label provider behavior as simulation and record what tests prove.
- IX: Pass. Existing contracts, host and simulations are extended rather than adding a component.

Ownership: `packages/contracts` defines versioned capability data, the Orchestrator host validates provider answers and owns its simulations, and the existing flag provider packages own their simulated storage. No new cross-cutting technology. Rechecked after design: pass, subject to tests proving compatibility and failure cases.

## Project Structure

### Documentation

`specs/059-real-launch/` contains this plan, specification, research, data model, contracts, quickstart and tasks. Update every site page left outdated, with state only in `docs/status/build.md`.

### Source Code

- `packages/contracts/src/domain/capabilities.ts`: versioned request/response schemas and exports; `packages/contracts/src/testing/` has conformance suites.
- `apps/orchestrator/src/domain/capability-plugins.ts`, `experiment-simulation.ts`, `metrics-scenario.ts`: pure validation and simulation decisions.
- `apps/orchestrator/src/app/` and `src/adapters/capability-plugins.ts`: invocation and host boundary; no provider implementation in the domain/application boundary.
- `apps/orchestrator/src/testing/` and `test/`, `test/integration/`: capability and experiment contracts, fast fakes and adapter contract suites.
- `packages/orchestrator-plugin-flags/` and `packages/orchestrator-plugin-flags-mock/`: existing simulation domain, adapter, fake, conformance and disk tests.
- `examples/metrics-disk/`, `examples/metrics-mock/` and the Orchestrator's experiment plugin adapters: existing simulated providers.
- `docs/status/build.md` and any architecture or product pages whose approved final design this slice changes.

**Ports**: Extend existing `CapabilityPlugins` and simulation store ports only as needed. For every changed port, keep its real adapter in the owning `src/adapters/`, fake and contract suite in `src/testing/`, and the same suite in `test/` and `test/integration/`. Existing ports with unchanged signatures still receive behavior tests when their contracts change. No new port is presumed.

**Structure Decision**: Preserve the monorepo's domain/application/adapter boundaries and simulation packages; the Orchestrator decides from validated evidence, never the provider.

## Complexity Tracking

No constitution exception or new cross-cutting dependency.
