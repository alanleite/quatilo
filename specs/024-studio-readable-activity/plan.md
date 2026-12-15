# Implementation Plan: Readable artifact activity

**Branch**: `024-studio-readable-activity` | **Date**: 2026-12-09 | **Spec**: [spec.md](spec.md)

## Summary

Use the existing artifact-event GET and stream. The web app derives execution and timeline views from those events without changing Studio, routes, fields or producers. Missing facts remain unknown.

## Technical Context

- TypeScript, Bun and React; existing Studio API port, HTTP adapter, fake and contract suite remain unchanged.
- Pure decisions and injected current time in `apps/studio-web/src/domain/artifact-events.ts`; React display in `apps/studio-web/src/adapters/page/screens/ArtifactEvents.tsx` and existing CSS/kit.
- Event flow-run names are objects; Studio flow-step events have a `flowRun`, not a flow name. Execution-step events have `executionRun`; execution start carries the name. PR events carry a URL and number, and stopped/cancelled events carry a category. Missing starts and unknown data remain visible without invented relationships.
- Test domain projections, time formatting, unknown/partial histories, safe links, repeated attempts, and server-rendered components. Existing GET and reconnect tests remain intact.
- Demonstrate the existing and updated panel with synthetic event data in an isolated disposable browser at desktop and mobile sizes; do not touch staging.

## Constitution Check

- I: No flow-specific code; names and step IDs come from the events.
- II–III: Read-only view; no approvals or effects change.
- IV, VIII: Deterministic tests and separately labeled synthetic visual evidence; unknown does not imply success.
- V–VI: No new production effects or agent sessions.
- VII: Uses the existing Studio API; no new integration.
- IX: Existing components and stream, no new dependencies or ports.

## Project Structure

- `apps/studio-web/src/domain/artifact-events.ts`: pure projection and formatting.
- `apps/studio-web/src/adapters/page/screens/ArtifactEvents.tsx` and existing style files: display.
- `apps/studio-web/test/domain/artifact-events.test.ts` and `test/integration/page.test.tsx`: domain and rendering evidence.
- Check `docs/status/build.md` and all other affected documentation; update any that the change leaves outdated.

## Complexity Tracking

No new architecture, port, dependency or constitution exception.
