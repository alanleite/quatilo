# Implementation Plan: AI rounds and artifact files

**Branch**: `065-ai-library-rounds` | **Date**: 2026-12-14 | **Spec**: [spec.md](spec.md)

## Summary

Studio freezes the considered library selection under the artifact lock when a round starts, uses it for every attempt and records it on the resulting version. The existing Runner `versions` input carries these files by hash. Studio validates an entire successful output and atomically records its version and new library files; the web app distinguishes the generation snapshot from current and approved selections.

## Technical context

- TypeScript, Bun, existing Zod/contracts, PostgreSQL, content store and React; no new dependency or cross-cutting technology. Existing dependencies and licenses remain as declared in workspace package files; no new license or service cost.
- Studio owns snapshot, filtering, validation, admission, history and API. Runner retains its existing read-only version materialization and content verification; Studio web is a reference API client.
- Storage: additive Studio migration, artifact row lock and transaction shared by store, work queue and facts; no destructive rewrite. Content uploaded by Runner exists outside the version transaction and may remain unreferenced on failure under existing cleanup.
- Tests: fast Bun tests with fakes, shared adapter contracts on fake and disposable PostgreSQL, Runner materialization tests, and deterministic upgrade/integration scenarios. Run `bun run check` and separately `bun run test:integration`.
- Baseline reported by the parent session: `bun run check:fast` passed before implementation (2,803 tests, 13.9s); not feature evidence.
- Limits are existing decimal byte limits: 10,000,000 per file, 20 considered, 100,000,000 retained. No new performance target.
- CI-001: binary snapshot, selection change and invalid-result retry in `apps/studio/test/app/rounds.test.ts` and `round-request.test.ts`; deliberately substitute current selection for stored snapshot and demonstrate failure.
- CI-002: failed batch, concurrency/replay and existing disregarded duplicate tests in Studio fast and store contract suites; deliberately allow duplicate admissions and demonstrate failure.

## Constitution check

Pre- and post-design: I pass, no prescribed flow; II pass, versions immutable and human approvals unchanged; III pass, no dispatch or approval changes; IV pass, deterministic failure-path tests and mutation proofs planned; V not applicable, no rollout mechanism; VI pass, existing read-only Runner isolation and access boundaries retained; VII pass, existing API and vendor-neutral ports, no new dependency; VIII pass, explicit synthetic versus integration and visual evidence; IX pass, reuse contracts and transaction. No exception or new cross-cutting decision required. The migration and compatibility need verification on disposable data before delivery.

## Project structure and ports

- `apps/studio/src/domain/{run,round,decisions,library,library-file,view}.ts`: snapshot and admission decisions, filtered request and public views.
- `apps/studio/src/app/{handle-fact,context,library}.ts`: read content, validate observations, allocate sufficient IDs, persist all effects within transaction; existing request paths and `main.ts` composition remain.
- `apps/studio/sql/migrations/003-*.sql`: nullable legacy snapshots and generated-origin history, retaining old data and grants.
- `apps/studio/src/ports.ts`: extend existing `StudioStore` only as needed for history and atomic changes. Its real adapter is `src/adapters/postgres-studio-store.ts`; fake `src/testing/studio-store.fake.ts` and `fake-database.ts`; shared suite `src/testing/studio-store.contract.ts`, run by `test/studio-store.contract.test.ts` and `test/integration/studio-store.contract.test.ts` (verify actual harness names during implementation). Existing `ContentStore` read is reused: adapter `src/adapters/postgres-content.ts`, fake `src/testing/content-store.fake.ts`, suite `src/testing/content-store.contract.ts`, tests `test/content-store.contract.test.ts` and `test/integration/content-store.contract.test.ts`; extend only if its contract changes. Existing `Facts`/`WorkRequests` transaction contracts must continue to pass.
- `packages/contracts/src/domain/types/studio-facts.ts`, generated `packages/contracts/schemas/`, and tests: support truthful generated-origin events without breaking historical person events. Run `bun run contracts:export`.
- `apps/studio-web/src/domain/api.ts`, `src/adapters/page/screens/{Step,Version,Library}.tsx`, fake and tests: present generation snapshot, unknown legacy, current/approved selections and generated history.
- `specs/007-studio/contracts/{api,round}.md`, `docs/status/build.md` and other affected documentation are implementation updates; site pages changed must be visually reviewed.

See [research](research.md), [data model](data-model.md), [contract](contracts/round-library.md), and [quickstart](quickstart.md).
