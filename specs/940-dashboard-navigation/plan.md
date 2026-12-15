# Implementation Plan: Dashboard views, tables and readable events

**Branch**: `940-dashboard-navigation` | **Date**: 2026-12-15 | **Spec**: [spec.md](./spec.md)

## Summary

The page gains tabs and a hash router; the existing page becomes the Runs view. Two new reads on the one port, `DevDatabase.tables()` and `DevDatabase.table(query)`, serve a Tables view through `/api/tables` and `/api/table`. Pure domain modules decide the table query, its order and masking (`domain/tables.ts`), the readable shape of a value (`domain/readable.ts`) and the events filter (`domain/events.ts`); the client draws them.

## Technical Context

**Language/Version**: TypeScript on Bun, as `apps/dashboard`.

**Primary Dependencies**: none new.

**Storage**: reads only; the catalog (`pg_class`, `pg_attribute`, `pg_index`) and any table of the schema.

**Testing**: domain tests (`test/domain/{readable,events,tables}.test.ts`); the `DevDatabase` contract suite on the fake and on PostgreSQL (`dashboard_test` schema).

**Constraints**: the client only draws; every decision is a domain function; read only; one short SELECT per read.

## Constitution Check

- Pure domain, infrastructure behind ports: new decisions are pure; the port gains two functions with fake and contract. Pass.
- Deterministic checks and failure paths: refused names, unknown tables, unreachable database and masking are tested. Pass.
- Docs current: How we work (dashboard) and `apps/dashboard/AGENTS.md`. Status names no dashboard. Pass.

## Design

**Tables** (`postgresDevDatabase.tables`): one catalog SELECT for the schema's tables (`relkind in ('r','p')`) and their `pg_total_relation_size`, then one `count(*)` per table, each its own read so one refused table leaves the others counted.

**Table** (`postgresDevDatabase.table`): the columns, primary key and identity flags from the catalog for that exact name; none means null. `orderColumnsOf` picks identity columns, else the first of `created_at`, `enqueued_at`, `started_at`, `recorded_at`, `saved_at`, `claimed_at`, `time`, else the primary key; `sortColumnsOf` adds the primary key's other columns as tie-breakers, each `desc nulls last`. The SELECT lists every column, `octet_length(<bytea>)` for binary ones, quoted identifiers, `where concat_ws(' ', <columns>::text) ilike $1` over `searchableColumns` (no binary or JSON column, none masked by name; `where false` when none is left) with `likePattern(search)`, `limit 100 offset <n>` (offset bounded to one million).

**App** (`app/read-tables.ts`): `readTable` parses the request with `tableQueryOf`, refuses a bad name without a read, turns null into a `missing-table` problem and masks the page with `maskedTablePage`.

**Page**: `page/format.ts` holds the shared formatting moved out of `client.ts`; `page/readable-view.ts` draws `readableOf`; `page/tables-view.ts` draws the Tables view and opens a row in the drawer through `openPanel`, read again every 2 seconds while the view is open and visible; `client.ts` routes, filters events and draws a fact's detail.

## Project Structure

```text
specs/940-dashboard-navigation/   spec.md, plan.md, tasks.md
apps/dashboard/src/domain/{tables.ts,readable.ts,events.ts}
apps/dashboard/src/app/read-tables.ts
apps/dashboard/src/{ports.ts,main.ts}
apps/dashboard/src/adapters/postgres-dev-database.ts
apps/dashboard/src/adapters/page/{client.ts,page.html,format.ts,readable-view.ts,tables-view.ts}
apps/dashboard/src/testing/{dev-database.fake.ts,dev-database.contract.ts}
apps/dashboard/test/domain/{tables,readable,events}.test.ts
apps/dashboard/AGENTS.md, docs/contributing/how-we-work.md
```

## Complexity Tracking

None.
