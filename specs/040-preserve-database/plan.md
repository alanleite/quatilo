# Implementation Plan: Preserve installation databases

**Feature**: [spec.md](spec.md)

## Summary

Replace schema recreation with a small transactional baseline and migration runner.
The CLI invokes the runner before starting services. Isolate destructive test
cleanup inside test-only code and disposable containers. The 039 upgrade branch
remains separate and must use the same runner before delivery.

## Technical Context

- Runtime: Bun and TypeScript; PostgreSQL through the existing `postgres` library.
- Baseline: current ordered package SQL, frozen at this feature's base commit.
- Storage: `quatilo` schema with ordered migration records and checksums.
- Concurrency: a transaction-scoped PostgreSQL advisory lock serializes preparation.
- Testing: synthetic suite and separate integration suite with ephemeral PostgreSQL.
- No additional dependencies or actual schema-change migration.

## Constitution Check

Pass: the CLI owns orchestration, SQL remains owned by its packages, existing ports
and adapters remain, and no component takes another's role. Acceptance and failure
paths are deterministic; critical invariant tests are mutation-checked. No real
model calls enter tests. Docs and screenshots accompany the change. No new
cross-cutting technology or dependency is introduced.

## Design

1. Replace `scripts/db-recreate.ts` with `scripts/db-prepare.ts`, exporting a
   function accepting baseline and migration lists for synthetic integration tests;
   its entry point supplies the real lists. In one transaction,
   acquire an advisory lock, classify the schema without modifying roles or data,
   and reject unknown states. On an empty target create roles, schema and baseline
   records, apply the fixed ordered SQL, and commit atomically. On a known target
   validate complete ordered history and checksums before any writes; apply pending
   migrations transactionally under the same lock. Unknown schemas, malformed
   records and mismatches fail closed. Do not mark a partial migration as applied.
   `up` declares coordination for its own PostgreSQL before starting services.
   For a separately managed shared database, the operator supplies `--coordinated`
   only after coordinating its other services; without it, pending migrations are
   refused. Migration SQL must work inside the transaction.
2. `apps/cli/src/app/up.ts` invokes the prepare script using its existing Processes
   port; the adapter, fake and contract remain unchanged. Output a clear diagnostic.
3. `scripts/test-database.ts` always provisions its own containers, ignoring
   `TEST_DATABASE_URL`. Test-only reset lives under `scripts/integration/`, with a
   guard tying its target to a secret issued by the test harness and a locally owned
   container; no product path can import it. Test refusal of missing secrets, unowned
   containers and non-local targets. Update every integration caller and CI.
4. A deterministic source check covers production TypeScript and executable SQL,
   excluding test-only files under `test/`, `src/testing/` and `scripts/integration/`,
   and rejects destructive statements; mutation tests exercise violations. Keep the
   legitimate before-truncate trigger. Pin the V0 checksum; later changes use migrations.
5. Update Architecture, Status, Contributing and agent instructions, including
   `apps/cli/AGENTS.md`, `packages/fact-log/AGENTS.md`,
   `packages/work-queue/AGENTS.md` and `packages/content-store/AGENTS.md`.
   Historical specs remain historical; the new spec supersedes their recreate rule.
   Update `package.json`, root `AGENTS.md`, `docs/contributing/how-we-work.md`,
   `docs/contributing/writing-docs.md`, `.opencode/skills/quatilo-verify/SKILL.md`
   and the package SQL comments. A development database can be discarded only
   outside product commands, by its operator.
6. `docs/architecture/distribution.md` defines 039's changed upgrade and rollback
   contract. Its unmerged branch is not edited by this feature.

## Acceptance Mapping

- FR-001–006 / SC-001–003: integration tests exercise empty, known, unknown,
  failed and concurrent preparation and hash preservation through `up`.
- FR-007 / SC-005: test harness tests prove supplied URLs are ignored and containers
  are owned and removed; run the full integration suite.
- FR-008 / SC-004: deterministic guard and planted violations.
- FR-009–011: approved architecture, status and contributor instructions.
- CI-001–004: record mutation evidence in quickstart, then restore the behavior.

## Risks

An operator must recreate pre-V0 databases separately; unknown databases are never
adopted or modified. Future migration coordination across machines is intentionally
not implemented here; spec 039 must fail closed until it can establish safety.
