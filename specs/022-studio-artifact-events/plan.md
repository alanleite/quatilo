# Implementation Plan: Artifact execution events

**Git Branch**: `022-studio-artifact-events` | **Feature Directory**: `specs/022-studio-artifact-events` | **Date**: 2026-12-08 | **Spec**: [spec.md](spec.md)

## Summary

Studio projects the approved facts into a public, reduced artifact event history. An authenticated GET reads the history and an authenticated SSE stream continues after a position. The reference client reduces both into an artifact timeline and execution progress. Alan approved the code allowlist, the nine Orchestrator facts and reduced failure categories; Alan expanded the scope to Studio artifact facts and delegated the remaining schema decisions to the lead, who specified the field exclusions and client behavior in the clarifications.

## Technical Context

- **Language and dependencies**: TypeScript, Bun, React, PostgreSQL and the existing fact log and contract packages.
- **Storage**: Studio-owned projected events in PostgreSQL, filled by a separately named fact reader from position zero. Its insert and cursor advancement commit together; the existing Studio reader cannot backfill already handled facts.
- **Testing**: Fast domain and application tests, shared port contracts against fake and PostgreSQL, process-level SSE and reconnect tests, UI reducer and rendering tests, and the complete `bun run check`.
- **Critical invariants**: Contract and process tests exclude unauthenticated reads, non-allowlisted facts, other artifacts and hashes. Demonstrate each guard by temporarily breaking it, running its test and restoring it.
- **Deployment**: Studio and reference web app in the company environment; authenticated users have the current all-artifacts access.
- **Constraints**: The stream and GET use the same projection, each event has an ordering position, and clients deduplicate after reconnection. The fact log serializes committed facts by order; the existing change-only SSE carries no event payload.

## Constitution Check

- I: Pass. Clients choose their own presentation; no flow, step or company process is hard-coded.
- II and III: Pass. This is read-only; no approvals, execution dispatch or mutable history changes.
- IV and VIII: Pass. Deterministic tests cover filtering, permissions, historic backfill, order, reconnect, failure and UI; screenshots and the complete check are separately evidenced.
- V and VI: Not applicable. This introduces no production side effect or agent session.
- VII: Pass. Studio owns the API and the reference client uses it.
- IX: Pass. Reuse the existing fact reader, transport stack, ports and UI components; no new dependency.

Studio owns projection and API; the web app owns its view. Recheck after design and review.

## Project Structure

- `apps/studio/src/domain/`: explicit allowlist and pure public projection; API route and cursor validation.
- `apps/studio/src/app/`: projection handling and authenticated read; reuse the artifact existence check.
- `apps/studio/src/ports.ts`, `src/adapters/`, `src/testing/`: projected-event store, PostgreSQL adapter, shared fake and contract suite. `apps/studio/sql/schema.sql` owns its table. The composition point runs its named fact reader and SSE.
- `apps/studio/test/` and `test/integration/`: projection, route, fake and PostgreSQL contracts, API process and stream recovery.
- `apps/studio-web/src/domain/`: event model and reducer. `src/app/`, `src/adapters/`, `src/testing/` and `src/ports.ts`: GET/SSE client, following lifecycle, UI and fake/contract tests.
- `docs/architecture/studio.md`, `docs/status/build.md` and `specs/007-studio/contracts/api.md`: update the API, architecture and built status.

## Complexity Tracking

The separate reader and projected history are necessary to backfill facts already passed by Studio's existing reader and to respect the fact-log rule that facts are read only through `createReader`. The projection prevents internal event fields from escaping; reading the internal table directly would violate that rule. No constitution exception is proposed.
