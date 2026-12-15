# Implementation Plan: Pilot proof

**Git Branch**: `066-pilot-proof` | **Feature Directory**: `specs/066-pilot-proof` | **Date**: 2026-12-14 | **Spec**: [spec.md](spec.md)

## Summary

Extend existing disposable integration journeys where they have gaps, then provide one command selecting the relevant tests through the existing synthetic harness. Record actual read-only historical observations separately from synthetic results and correct the status pages.

## Technical Context

**Language/Version**: TypeScript and Bun.

**Dependencies**: Existing test harness, Docker, PostgreSQL image, pinned OpenCode image, local Git and existing packages. No new dependency.

**Storage**: Per-test temporary directories, disposable Docker volumes and PostgreSQL.

**Testing**: Existing CLI, Studio, Orchestrator and Runner end-to-end tests run through `scripts/synthetic-session/run.ts`; this runner wraps Docker, blocks session egress and supplies synthetic credentials. Run `bun run check`, `check:fast` and the full integration suite separately.

**Critical invariants**: CI-001 is guarded by the existing synthetic harness self-tests and isolation checks. Demonstrate failure in a throwaway copy or by injecting an unexpected provider request, and verify supplied database URLs are replaced with disposable URLs.

**Constraints**: No real models, tokens or shared database. The test runner must clean its own resources; missing prerequisites fail, not skip. Alias protection and stopped resolution remain explicit dependencies until their changes reach main.

## Constitution Check

- I–III: Existing component ownership and approval decisions remain unchanged; the proof exercises configuration and authorization.
- IV: Tests use real behavior with deterministic synthetic provider responses and exercise refusal and cleanup paths.
- V: No production effect; historical evidence is read-only.
- VI: The proof states measured workspace-copy limits, never assumes container isolation.
- VII: No provider neutrality inferred from one historical provider.
- VIII: Each synthetic, stand-in and real observation is labeled with its evidence and limitations.
- IX: Extend and compose existing tests rather than create a parallel platform.

These checks hold after design. CLI owns lifecycle; Studio owns accounts and flow approvals; Orchestrator owns listener and rerun; Runner owns run preparation and cleanup. This change adds no production behavior or ports.

## Project Structure

- `apps/cli/test/integration/app-up.test.ts` and `apps/studio/test/integration/studio.e2e.test.ts`: lifecycle, accounts and persistence as needed.
- `apps/orchestrator/test/integration/orchestrator.e2e.test.ts`: matching listener, one execution and rerun behavior.
- `apps/runner/test/integration/run-step.e2e.test.ts` and existing disk adapter tests: distinct run folders, failure cleanup and workspace sentinels.
- `scripts/` and `package.json`: a documented focused command selecting these existing suites via the synthetic harness, with explicit pending results.
- `docs/contributing/how-we-work.md`, `docs/status/releases.md`, `docs/status/build.md`: reproducible command, real evidence references and current status.
- `specs/066-pilot-proof/`: proof specification, research, quickstart and tasks.

**Ports**: None added or changed. Existing real adapters and their fake/contract tests remain unchanged.

## Complexity Tracking

None. Existing end-to-end tests are retained as project precedents; no new production component or cross-cutting dependency is introduced.
