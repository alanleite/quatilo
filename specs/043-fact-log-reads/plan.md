# Implementation Plan: Fact Log Reads

**Branch**: `043-fact-log-reads` | **Date**: 2026-12-12 | **Spec**: [spec.md](spec.md)

## Summary

Move component fact-log queries into the package and check artifact history against
the contracts before the Orchestrator acts on it. Invalid-fact handling follows
the maintainer's approved direction.

## Technical Context

- TypeScript, Bun, PostgreSQL and postgres.js, all already decided.
- Keep each query in the caller's existing transaction and preserve ordering,
  filtering, projection, read-your-writes and the initial reader position.
- `FactStore` gains operations for artifact and flow-run history and starting a
  reader at the end. The package's application functions convert results as
  appropriate; the Orchestrator's history read refuses a contract failure.
- Keep the documented read-only dashboard exception. Integration tests which
  deliberately exercise database privileges may be moved to the owning package
  rather than weaken the boundary.
- CI-001: contract refusal tests assert no effects or advancement; mutate the
  validation to prove failure. CI-002: checker tests inject external table
  access and show the check fails.
- Run synthetic `bun run check` and disposable PostgreSQL
  `bun run test:integration`; no provider credentials or paid test calls.

## Constitution Check

Before and after design: I, V and VI are not applicable to this internal
boundary; II and III pass because approvals remain checked and no person is
replaced; IV and VIII pass with deterministic failure tests and evidence; VII
passes with no new provider or dependency; IX passes by extending existing
ports rather than introducing a component. No new technology is chosen.

## Project Structure

- `packages/fact-log/src/ports.ts`: extend `FactStore`; adapter
  `src/adapters/postgres-store.ts`, fake `src/testing/fact-store.fake.ts`,
  suite `src/testing/fact-store.contract.ts`, both
  `test/fact-store.contract.test.ts` and
  `test/integration/fact-store.contract.test.ts`.
- `packages/fact-log/src/app/` and `src/index.ts`: expose fact reads through
  package operations, preserving the contracts' validation and conversion.
- `apps/studio/src/adapters/log-facts.ts`: use the package for flow-run reads;
  its Facts fake and contract remain the component-level comparison.
- `apps/orchestrator/src/adapters/log-facts.ts`, `src/app/`, `src/main.ts`,
  `src/testing/facts.fake.ts` and `src/testing/facts.contract.ts`: consume and
  propagate refusal while preserving transaction rollback and reporting.
- `scripts/check-architecture.ts` and its test: reject external access to
  fact-log tables, with the documented dashboard exception.
- `docs/status/build.md` and any other docs left outdated: report only verified
  progress. `docs/architecture/communication.md` records the approved sentence.

## Complexity Tracking

None: the existing fact-store port, contract suite and reader are extended.
