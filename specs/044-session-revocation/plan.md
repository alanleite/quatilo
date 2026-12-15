# Implementation Plan: Session revocation

**Git Branch**: `044-session-revocation` | **Feature Directory**: `specs/044-session-revocation` | **Date**: 2026-12-12 | **Spec**: [spec.md](spec.md)

## Summary

Studio owns token validity and the two authenticated streams. Add a sign-out
operation that ends only the presented token. Check validity before every
stream message, including connection and keep-alive messages, and on idle
polls; close on invalidity. The web client verifies the session after a
stream ends before deciding whether to return to sign-in.

## Technical Context

**Language/Version**: TypeScript and Bun.
**Primary Dependencies**: Existing Bun, postgres.js and React dependencies.
**Storage**: Existing PostgreSQL session token table.
**Testing**: Fast tests with fakes and the existing integration suite; no paid
calls. `bun run check` and `bun run test:integration`.
**Critical invariants**: CI-001: stream invalidation tests for both streams;
CI-002: sign-out and token-store contract tests. Temporarily break each behavior
and run its test to prove it fails; restore it afterwards.
**Target Platform**: Studio and the optional Studio web application.
**Project Type**: HTTP API and client.
**Performance Goals**: Reuse the existing one-second stream polling cadence.
Validate each message before enqueueing it, including each event in a batch.
**Constraints**: Authentication failure closes the stream without messages;
no new infrastructure or dependencies. A database lookup immediately before
an enqueue does not make the two atomic across processes. A revocation can
commit or a token can expire after the check and before the message is
enqueued. The lead accepts this limit; see [research.md](research.md).
**Scale/Scope**: The authenticated Studio streams, existing session store,
and the reference client.

## Constitution Check

- I: Pass; no company process is introduced.
- II, III, V: Not applicable; no approval, execution or production effect changes.
- IV: Pass; deterministic tests cover valid and invalid sessions and both streams.
- VI: Not applicable; agent execution is unchanged.
- VII: Pass; the API exposes sign-out to every client.
- VIII: Pass; checks and mutation evidence are recorded.
- IX: Pass; existing store, polling cadence, client and ports are reused.

Studio owns session validity and streaming; Studio Web uses its public API.
No new cross-cutting technology is chosen. The maintainer approved the
architecture wording on 2026-12-12. These checks remain applicable after design.

## Project Structure

### Documentation

`spec.md`, `plan.md`, `research.md`, `data-model.md`, `quickstart.md`,
`contracts/`, `tasks.md` and the quality checklist live in this feature folder.

### Source Code

- `apps/studio/src/domain/api.ts`: route the sign-out operation.
- `apps/studio/src/app/handle-request.ts`: validate the presented token and end it.
- `apps/studio/src/ports.ts`: extend the existing StudioStore port.
- `apps/studio/src/adapters/postgres-studio-store.ts`: end one token.
- `apps/studio/src/testing/studio-store.fake.ts` and
  `apps/studio/src/testing/studio-store.contract.ts`: equivalent fake and
  contract; the existing fast and integration contract tests run it.
- `apps/studio/src/main.ts`: check the token in both stream loops.
- `apps/studio/src/adapters/stream-events.ts`: send a batch one event at a
  time with a validity check immediately before each event. Its adapter test
  deterministically revokes between events.
- `apps/studio/test/` and `apps/studio/test/integration/`: sign-out, stream
  lifecycle, valid paths and database behavior.
- `apps/studio-web/src/ports.ts`, its HTTP adapter, fake, contract and
  `src/adapters/page/`: use server-side sign-out and detect invalid sessions
  after stream closure without treating a transient failure as sign-out.
- `apps/studio-web/test/`: client behavior and contract coverage.
- Existing API contract, Studio architecture and Build status: keep current.

**Ports**: StudioStore and StudioApi already have real adapters, fakes, shared
contract suites and fast and integration contract tests. Extend them rather
than add ports.

## Complexity Tracking

The small stream adapter exposes the batch boundary for a deterministic
revocation-between-events test. A black-box timing race cannot prove that
the check happens between two events.
