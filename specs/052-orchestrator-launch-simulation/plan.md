# Implementation Plan: Simulated launch

**Git Branch**: `052-orchestrator-launch-simulation` | **Feature Directory**: `specs/052-orchestrator-launch-simulation` | **Date**: 2026-12-12 | **Spec**: [spec.md](spec.md)

## Summary

The Orchestrator owns a pure launch decision over an approved launch configuration and recorded observations. The application records each decision and intended action before performing it through the capability port; it records every returned observation or uncertainty. Replay consumes facts only, producing the same decisions without issuing effects. A local command demonstrates healthy, breached-threshold and missing-metric scenarios against the five simulated capabilities.

## Technical Context

**Language/Version**: TypeScript and Bun, as in `docs/architecture/decisions.md`.

**Primary Dependencies**: Existing `@quatilo/contracts`, fact log and Orchestrator capability host from PR #85, and the five independent capability PRs. No real vendor or network provider is required.

**Storage**: Versioned launch facts in the existing fact log and the Orchestrator's transactional run state. Provider simulation state lives outside the workspace. The local command uses its own disposable PostgreSQL, never the shared development or any production database.

**Testing**: Pure domain replay and policy tests, application tests with in-memory ports, shared port contracts, and integration tests against local installed plugins and disposable PostgreSQL. No provider tokens.

**Critical invariants**: CI-001 deliberately removes the unknown-signal guard and requires the corresponding test to fail. CI-002 deliberately allows a pending uncertain action to be dispatched again and requires the restart/replay test to fail. Restore the implementation and record both results.

**Target Platform**: Company's Bun host; local simulation on macOS or Linux.

**Project Type**: Orchestrator launch use case and local simulation entry.

**Performance Goals**: `check:fast` under 60 s; `check` and `test:integration` under 480 s, without weakening tests.

**Constraints**: No live credentials, real vendors or network service in the scenarios. An experiment is optional for a company's policy but exercised by the examples. Providers observe and act; they never decide.

**Scale/Scope**: Three reproducible scenario traces and the generic policy/decision mechanism needed for them, not a fixed company lifecycle.

## Constitution Check

- I — Pass: a policy supplies rollout stages, thresholds, targets and optional experiment; the three traces are examples, not fixed process paths.
- II — Pass: only people approve; providers and the controller neither approve nor change artifacts.
- III — Pass: the launch begins only from an approved configuration and records its version; the existing approval boundary remains authoritative.
- IV — Pass: missing, stale, invalid, future, unknown and failed signals hold; an unknown external outcome is observed before another attempt.
- V — Pass: the Orchestrator verifies effects; breach disables exposure and requests rollback, including when alert delivery is uncertain.
- VI — Pass: this PR creates no agent sessions and does not claim plugin filesystem or network isolation.
- VII — Pass: capability ports and simulated providers do not depend on a real vendor; no new Studio API is claimed.
- VIII — Pass: the traces, replay and mutation checks distinguish simulation from real service delivery.
- IX — Pass: reuse the existing fact log, Clock, Ids and capability host; do not introduce a new infrastructure component.

The Orchestrator owns launch policy and facts; `packages/contracts` owns event schemas, not decision logic. The company owns the configuration. The second check after design retains these assessments; final interfaces are reconciled with the five PRs before implementation.

## Project Structure

```text
apps/orchestrator/src/domain/          pure launch state, decision and replay
apps/orchestrator/src/app/             launch use case and effect coordination
apps/orchestrator/src/ports.ts         existing capability, facts, store, Clock and Ids ports
apps/orchestrator/src/adapters/        existing plugin host and transactional persistence
apps/orchestrator/src/testing/         fakes and shared port contracts
apps/orchestrator/test/                policy, replay and application tests
apps/orchestrator/test/integration/    local plugin and fact-log integration tests
packages/contracts/src/domain/         versioned launch fact schemas
packages/contracts/schemas/            generated event schemas
examples/                              local scenario definitions and plugin configuration
scripts/                               deterministic scenario command and invariant proof
docs/                                  product, architecture and status updates
```

**Ports**: Reuse the existing `CapabilityPlugins`, `Facts`, `OrchestratorStore`, `Clock` and `Ids` ports and their fakes and suites. Extend an existing port only if the final fact-log interface cannot persist and replay launch facts atomically; if changed, update its adapter, fake and common contract tests together. The application imports no provider adapter.

**Structure Decision**: Extend the Orchestrator's existing execution aggregate and transaction pattern rather than add a component or independent background service. The exact integration point is checked against the final base and capability branches in Phase B.

An existing artifact-fact projection is not assumed to contain the full launch history: write an ordered Orchestrator projection of its own launch facts in the same transaction as each fact, and read the projection for replay; reads from the fact log itself go through `createReader`, never a new direct table query. Lock the launch and deduplicate its logical action before allocating another operation id; fact-id uniqueness alone is not semantic deduplication. A lost database commit is reconciled by re-reading durable state before any effect. Tests cut execution before and after each commit and provider call and exercise concurrent controllers.

## Dependency and PR Base

Phase A starts on updated `origin/main` as required by `feature:start`; it records only the new spec artifacts. Once all five PRs exist, create a dedicated integration branch from the final PR #85 head, merge the five capability branches into it, and push it without merging to `main`. Merge that integration branch into `052-orchestrator-launch-simulation`, resolve only actual conflicts and run the final checks. Open the launch PR with the integration branch as its base so its diff contains the launch work, not the five prerequisite implementations. Link PR #85 and each capability PR, identify the integration branch and its exact heads, and leave every PR unmerged. If an upstream branch changes, update the integration branch and rerun affected checks; do not silently take dependencies from unrelated branches.

## Complexity Tracking

No constitution violation is proposed. The integration branch is a review base for the requested unmerged dependencies, not a new product component.
