# Implementation Plan: Studio HTTP contract tests

**Branch**: `042-studio-api-contract-tests` | **Date**: 2026-12-12 | **Spec**: [spec.md](spec.md)

## Summary

Extend integration evidence for the existing StudioApi HTTP adapter against the
real Studio process and disposable PostgreSQL. The existing shared port suite
already covers every route; add missing essential assertions and success paths
in `test/integration/`, without modifying `src/` or SQL.

## Technical Context

**Language/Runtime**: TypeScript and Bun. **Storage**: disposable PostgreSQL.
**Dependencies**: existing test dependencies. **Platform**: local development.
**Testing**: existing fake and real contract suite, additional HTTP integration
tests, `bun run check` and `bun run test:integration`.
**Constraints**: no production changes or paid calls; fast check under 60 s,
full check under 480 s.
**Critical invariants**: CI-001 is proven by temporarily renaming an essential
field in Studio's response, running the relevant test and restoring the source.

## Constitution Check

- I, II, III: No product behavior or approval changes.
- IV, VIII: Real exchanges and failure paths are checked deterministically;
  mutation evidence distinguishes a meaningful assertion from a passing test.
- V, VI: Tests use isolated disposable databases and synthetic inputs; no agent
  session or production effects are added.
- VII: No dependency or public boundary changes.
- IX: Existing process harness and client adapter are reused.

These gates pass before and after design. Studio owns the server behavior;
Studio Web owns its adapter and contract tests. No new technology is chosen.

## Project Structure

- `apps/studio-web/test/integration/`: real Studio contract assertions and fixtures.
- `specs/042-studio-api-contract-tests/`: specification and evidence.
- `docs/status/build.md`: development-check status after this change.

**Ports**: No port is added or changed. Existing `StudioApi` has HTTP adapter
`src/adapters/http-studio-api.ts`, fake `src/testing/studio-api.fake.ts` and
suite `src/testing/studio-api.contract.ts`; its tests run against the fake and
real adapter. Additional integration-only setup uses the existing PostgreSQL
test dependency and disposable database to seed synthetic facts or state,
not production app imports or a new dependency. The production web app still
reaches Studio only through its API; its manifest test must pass.

## Complexity Tracking

No violations.
