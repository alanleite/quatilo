# Implementation Plan: Studio artifact lists

**Git Branch**: `053-studio-list-queries` | **Feature Directory**: `specs/053-studio-list-queries` | **Date**: 2026-12-13 | **Spec**: [spec.md](./spec.md)

## Summary

Studio owns a versioned list of bounded summaries and one collection stream. A dedicated PostgreSQL query selects current data, filters before limiting and never calls the full artifact reader. The existing list and Home stay unchanged.

## Technical Context

TypeScript, Bun, PostgreSQL, postgres.js and existing Zod; no new dependency. Studio API clients are authenticated people and company integrations. The default page is 50, maximum 100, ordered by creation descending and ID ascending. The unsigned cursor encodes position and filters, which are validated against the query; every request is separately authorized. Roles are read live per query; role file changes do not change the timestamp or stream. Data and state changes use coordinated schema migration, not baseline changes.

CI-001 has a test that revokes and expires a token before a pending signal and asserts no signal is sent; disable validation to prove failure. CI-002 has a barrier-controlled test that changes data between stream initialization and list read, and another during a disconnect; disable refresh on reconnect/dirty signal to prove failure. Synthetic tests and integration contracts cover invalid requests and transactional rollback.

The design must not assume a time-based `updatedSince` is a lossless change cursor; the stream and documented refresh protocol handle concurrency. No production throughput target is claimed. The list reads current field/input/reaction data only and filters before limit.

## Constitution Check

I: pass, no company-specific flow. II and III: pass, no changes to approvals or execution. IV: pass, deterministic acceptance and failure tests. V and VI: not applicable, no launch mechanism or agent access changes. VII: pass, client-neutral HTTP. VIII: pass with test evidence and honest limits. IX: pass, existing ports and dependencies, one new query and one revision mechanism. Studio owns all behavior. Recheck after detailed design: same verdict, subject to model review.

## Project Structure

`apps/studio/src/domain/` owns query validation, cursor, summary and outstanding-action decision. `src/app/` orchestrates authenticated query and live stream. `src/ports.ts` extends StudioStore; `src/adapters/postgres-studio-store.ts` implements it; `src/testing/studio-store.fake.ts` and `studio-store.contract.ts` share the contract, tested by `test/studio-store.contract.test.ts` and `test/integration/studio-store.contract.test.ts`. `src/main.ts` handles transport and cancellation. Ordered, non-destructive SQL belongs to Studio and follows the repository migration registry. The existing 007 API contract, feature contract, `docs/status/build.md`, and tests stay current. Studio Web is not changed.

## Complexity Tracking

The one-row collection revision serializes collection-relevant writes, a deliberate cost for correct commit order and coalesced notifications without a separate event service. Measure synthetic contention; no new dependency.

## Design

1. Add an `updated_at` to artifact state, backfilled conservatively to migration time so old records are not mistakenly excluded by incremental time filters. Every committed Studio artifact change advances it in the same transaction; document that role file changes do not and cannot be recovered through this time filter. Prevent timestamp regression. Historical exact update times are not reconstructed.
2. Add a singleton collection revision updated transactionally after the artifact row and before fact writes, in a consistent lock order. Initial revision is captured before acknowledging the stream. On each tick revalidate the token, then compare revision and send at most one pending content-free signal; close on failure, expiration or revocation and stop on cancellation. No history replay is promised. Reconnection always triggers a bounded reread.
3. A client awaits the stream's ready signal, starts its bounded read, marks dirty on notifications during read and rereads as needed; on disconnect it considers the view stale and refreshes after reconnect. Tests use barriers for the initialization, read and reconnect races.
4. The store obtains the latest flow and current step, current version's fields and the caller's input/reaction only; no historical data or private values in the returned summary. The title comes from the existing artifact title column, never another person's input. The store reads batches of at most 100 candidates; the app applies the single pure domain eligibility decision before returning results, and reads at most five batches per request. On a full page the cursor stores the last returned position; on a short page after the batch cap it stores the last scanned position. A null cursor requires a read past the position that finds no rows. Only absence of a cursor denotes the end. Changing query refuses the cursor. Do not claim cryptographic integrity: a modified valid position is authorized and only changes where the caller starts.
5. Apply archive, flow/current step and updated-since in the candidate query; apply per-person action before returning results. Explicitly refuse malformed or repeated query parameters and invalid times. Default excludes archived; archived-only and all are explicit settings. Older routes and their parsing remain untouched.

## Research and Phase 1

See [research.md](./research.md), [data-model.md](./data-model.md), [contract](./contracts/api.md), and [quickstart.md](./quickstart.md).
