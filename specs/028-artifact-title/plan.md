# Implementation Plan: Artifact title

**Branch**: `028-artifact-title` | **Date**: 2026-12-09 | **Spec**: [spec.md](spec.md)

## Summary

Studio stores an artifact title and whether a person has overridden it. A flow may name a step and a read-only string field as its title source; its saved flow copy supplies the declaration while a run is in progress. Studio updates the title when it records that step's version, unless a person has changed it. An authenticated rename locks the same artifact and records the change and a person fact in one transaction. Existing artifact list and detail views expose the title.

For PR-ready events, Studio's projection uses the work item in the Runner fact and the already projected execution-step-started event, scoped to the artifact; only an unambiguous match yields `executionRun`.

## Technical Context

- TypeScript, Bun, Zod and PostgreSQL; no new dependencies.
- The schema is recreated until the first release, per `docs/architecture/decisions.md`.
- Fast domain and API tests use fakes; adapter contracts run on PostgreSQL. The full gate is `bun run check`.
- CI-001: exercise the human/AI ordering and concurrent writes; temporarily break the override guard and demonstrate test failure.
- CI-002: force fact-write failure and verify rollback; temporarily break atomicity and demonstrate test failure.
- Runs inside the company's environment, serving authenticated clients; no changes to staging or Studio web features.

## Constitution Check

- I: Pass. The workspace declares the field; Studio has no flow-specific branch.
- II: Pass. AI versions remain immutable; person title changes enter through Studio and leave immutable person facts.
- III: Pass. Title changes do not authorize executions or alter approved versions.
- IV: Pass. Deterministic tests include invalid requests, rollback and races.
- V–VI: Not applicable: no deployment effects or agent access changes.
- VII: Pass. The new operation is authenticated and API-first; no vendor dependency.
- VIII: Pass. Tests and visual docs review provide bounded evidence.
- IX: Pass. Existing artifact transactions, ports and fact projection are reused.

These gates remain satisfied after the design below. Studio owns its fact type and all behavior; the contracts package holds the shared fact schema. The example workspace owns the text and skill.

## Project Structure

- `apps/studio/src/domain/`: parse flow declaration, decide title updates and rename, validate the route, project activity, return title in artifact views.
- `apps/studio/src/app/`: make title decisions under the existing artifact row lock and attach execution identifiers during fact projection.
- `apps/studio/src/adapters/postgres-studio-store.ts`, `apps/studio/sql/schema.sql`: persist title and human override.
- `apps/studio/src/ports.ts`, `src/adapters/postgres-artifact-events.ts`, `src/testing/artifact-events.fake.ts`: lookup a previously projected execution start by artifact and work item in the current transaction.
- `apps/studio/src/testing/`: update store and activity contract suites and fakes; run both suites on the fake in `apps/studio/test/` and PostgreSQL in `apps/studio/test/integration/`.
- `packages/contracts/`: person title fact and generated schemas.
- `examples/workspace/`: title field and skill.
- `specs/007-studio/contracts/`, `docs/architecture/studio.md`, `docs/product/workspace.md`, `docs/status/build.md`: keep contracts and site accurate.

## Complexity Tracking

No new component, dependency, abstraction or cross-cutting technology.
