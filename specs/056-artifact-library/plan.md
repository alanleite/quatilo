# Implementation Plan: Artifact file library

**Git Branch**: `056-artifact-library` | **Feature Directory**: `specs/056-artifact-library` | **Date**: 2026-12-14 | **Spec**: [spec.md](spec.md)

## Summary

Studio owns the permanent file library and a serialized selection revision. It records attachment history and immutable reaction snapshots, exposes authorized upload and download through the Studio API and web app, and emits approved file references for the Orchestrator to check and hand to execution sessions. Studio rounds do not receive the library and their outputs do not enter it in this delivery.

## Technical Context

**Language/Version**: TypeScript and Bun.

**Primary Dependencies**: Existing Bun, PostgreSQL, Zod and React; no new service or dependency.

**Storage**: PostgreSQL, with content owned by `packages/content-store`. Add ordered migrations; do not edit the frozen baseline.

**Testing**: Synthetic domain, use-case, public API and fake contracts; adapters on disposable PostgreSQL in the serialized integration suite; scripted Runner paths, no paid provider. The browser pool captures both artifact presentations and the step screen.

**Critical invariants**: CI-001 is guarded by stale selection, A→B→A and concurrent reaction tests, and an Orchestrator tampering test; CI-002 by populated-upgrade comparison and rollback tests; CI-003 by unauthorized and guessed-ID tests. For each invariant, temporarily break the guard, run the targeted test to show it fails, restore and rerun.

**Target Platform**: Company-operated Studio, Orchestrator and Runner, and authenticated browser clients.

**Constraints**: 10 MB per file, 20 considered files and 100 MB retained per artifact; bounded upload reads; public API never returns hashes. Existing schema, facts and public contracts remain readable. `bun run check` and `bun run check:fast` retain their budgets.

## Constitution Check

- I: Pass. No company flow is hard-coded.
- II: Pass. Only people change library selections and approve; versions and old reactions remain immutable.
- III: Pass. The Orchestrator checks the selection as well as the version before dispatch and passes only the approved snapshot.
- IV: Pass. Deterministic positive, failure, stale, race and migration tests; no production metrics requirement.
- V: Pass. No production effects or irreversible external operation introduced.
- VI: Pass. The Runner receives only the approved references; no extra credentials or services.
- VII: Pass. The web app uses the same authenticated public API and existing vendor-neutral content port.
- VIII: Pass. Synthetic, integration and visual evidence are reported separately.
- IX: Pass. Existing component ports, events and persistence are extended, not a new component; deferred round integration stays explicitly visible.

Rechecked after Phase 1: the same gates pass, subject to implementation and evidence.

## Project Structure

```text
apps/studio/src/domain/      library decisions, views, reaction and facts
apps/studio/src/app/         authenticated library operations and transaction
apps/studio/src/adapters/    HTTP boundary, PostgreSQL StudioStore and content adapter
apps/studio/src/testing/     updated store/content fakes and contracts
apps/studio/sql/migrations/  ordered Studio migration
apps/studio-web/src/         StudioApi, HTTP adapter, fake, artifact and step screens
apps/orchestrator/src/       approval verification and session request
packages/content-store/      transaction-aware content write and its migration/grant
packages/contracts/          compatible internal facts and exported schemas
scripts/                     migration registry and preserved-data tests
specs/056-artifact-library/  spec, plan, research, contracts, quickstart and tasks
```

**Ports**: Studio's `StudioStore`, `ContentStore` and `Facts`, the shared package's `ContentStore`, and the web app's `StudioApi` retain their real adapters, fakes and shared contract suites. Extend each touched fake and both its contract tests; preserve the shared fake transaction semantics. No new cross-component app imports.

**Structure Decision**: Studio serializes changes on the existing artifact lock and owns the library and reactions; `packages/content-store` owns bytes and its SQL; `packages/contracts` owns events; the Orchestrator verifies facts and requests sessions; the web app uses only the public API.

## Complexity Tracking

No constitutional violation or new cross-cutting technology is proposed.
