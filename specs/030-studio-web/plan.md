# Implementation Plan: Studio work and execution views

**Git Branch**: `030-studio-web` | **Feature Directory**: `specs/030-studio-web` | **Date**: 2026-12-09 | **Spec**: [spec.md](spec.md)

## Summary

Evolve the existing Studio web client into the approved three-view experience. Derive the home and execution views from Studio responses and the artifact activity history. Keep actions on the existing step adapter and Studio API, and retain generic flow navigation when the navigation file does not match. Use the documentation site's visual identity in both themes.

## Technical Context

- **Language/Version**: TypeScript and Bun, React as already decided in `docs/architecture/decisions.md`.
- **Dependencies**: Existing React, Bun and Geist dependencies; no new package.
- **Storage**: Existing Studio API; the requested theme selector keeps its preference in browser storage, with no new server data.
- **Testing**: Bun domain tests, server-rendered page tests, existing fake and integration tests; `bun run check`; visual captures in the disposable browser pool.
- **Critical invariants**: CI-001 is tested through the existing reaction sequence and page permission behavior, including stale refusals. CI-002 is tested through incomplete and terminal event sequences. For each, deliberately break the guarded condition, run its targeted test to observe failure, then restore it.
- **Target Platform**: Modern browser at desktop and mobile widths; signed-in workspace users.
- **Performance Goals**: Preserve the 60-second fast and 480-second full check budgets.
- **Constraints**: No new API routes or event types, no hard-coded company flow IDs, no fabricated information, no changes to staging or Prod.
- **Scale/Scope**: Three connected views over existing artifacts, flow runs, steps and event histories.

## Constitution Check

Before research and after design:

- I: Pass. Classify by returned actions and activity, not company identifiers.
- II: Pass. People react through Studio on the version shown; server remains authoritative.
- III: Pass. No execution or approval decision moves to the client.
- IV: Pass. Tests exercise refusals, missing information and event ordering; unknown is not success.
- V: Not applicable. No rollout or external effects are introduced.
- VI: Not applicable. No agent-session access changes.
- VII: Pass. Existing public Studio API and optional client only.
- VIII: Pass. Tests and separately identified synthetic screenshots provide evidence without claiming production observation.
- IX: Pass. Existing client, components, API port and fake are reused; no dependency or new cross-component mechanism.

The Studio web client owns presentation and client-side projections; Studio owns data and authorization, and the Orchestrator owns execution. Neither backend changes.

## Project Structure

```text
specs/030-studio-web/     specification, plan, research, model, UI contract, quickstart and tasks
apps/studio-web/src/domain/     pure home and activity projections, routes and existing action decisions
apps/studio-web/src/adapters/page/     screens, effects, shell, theme and styles
apps/studio-web/src/testing/    fixtures and existing StudioApi fake
apps/studio-web/test/           domain and component/adapter tests
docs/status/build.md             current implementation status and known gaps
```

**Ports**: No new or changed port. `StudioApi` in `apps/studio-web/src/ports.ts` already has `http-studio-api.ts`, `studio-api.fake.ts`, `studio-api.contract.ts`, and fake and real contract tests.

**Structure Decision**: Keep decisions pure in the domain and existing effects in the page adapter. Home reads the current open steps and each artifact's existing event history; the screen must surface per-artifact failures and avoid presenting stale/partial history as complete. Existing follow mechanisms refresh after updates without granting new capabilities. Preserve the existing version-specific reaction path.

## Complexity Tracking

None. The established page-adapter effects remain as described by spec 008; no new port or backend mechanism is added.
