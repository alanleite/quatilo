# Research: Preserve installation databases

## Existing preparation

`scripts/db-recreate.ts` currently changes roles before checking the schema and
drops it when the SQL checksum differs; `apps/cli/src/app/up.ts` invokes it.
It must be replaced rather than extended. The ordered package SQL is the V0.

## Test isolation

`scripts/test-database.ts` normally creates a disposable container per worker but
accepts `TEST_DATABASE_URL`. Individual integration fixtures currently call the
same destructive product helper. Move cleanup to a test-only helper guarded by
proof of the harness-owned container, and remove the supplied-URL path.

## Upgrade

`docs/architecture/distribution.md` on the base says upgrade never connects to
PostgreSQL. The maintainer approved replacing that decision. The not-yet-merged
039 branch owns its implementation; this delivery establishes the reusable
schema preparation and the contract it must call.
