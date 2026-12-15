# Implementation Plan: The dashboard's own read-only database user

**Branch**: `944-dashboard-database-role` | **Date**: 2026-12-15 | **Spec**: [spec.md](./spec.md)

Stacked on #136 (`931-single-binary`), which adds the installed dashboard service.

## Summary

`scripts/db-prepare.ts` creates `quatilo_dashboard` (login only with `QUATILO_DASHBOARD_PASSWORD`, read-only sessions) before it applies migrations, in the first preparation and in a migrating one. The new migration `dashboard-001-reader` grants it read access. The CLI's `state.json` gains an optional `passwords.dashboard`; `up` and `install` generate it for a new data folder and pass it to schema preparation, and the installed dashboard service gets `databaseUrl(state, "dashboard")`.

## Constitution Check

- Each package owns its SQL: the grants are the dashboard's migration, listed in `scripts/schema-files.ts` and `scripts/db-prepare.ts`; roles stay where every role is created. Pass.
- Failure paths tested: refused writes, no login without a password, a missing password in an older data folder. Pass.
- Docs current: Decisions, Studio, Distribution, Status, How we work, the CLI's and the dashboard's AGENTS. Pass.

## Design

- `ensureDashboardUser(tx, password)`: if `pg_roles` has no `quatilo_dashboard`, `create role ... login password %L` from a transaction-local setting, or `nologin` when none; then `alter role ... set default_transaction_read_only = on`.
- Migration: `grant usage on schema quatilo`, `grant select on all tables in schema quatilo`, `alter default privileges in schema quatilo grant select on tables`, `create policy facts_by_dashboard ... for select ... using (true)`.
- `state.ts`: `passwords.dashboard` optional; `databaseUrl` throws without it; `databasePasswords(state)` builds the environment for schema preparation, used by `up` and by the installation's database adapter.
- The bundled candidate's coordinated schema preparation checks whether its enclosing private installation already has a dashboard service and matches the database URL. For the legacy service it creates or reuses `dashboard-password` (0600), leaving `state.json` readable by the preceding CLI. When the service starts the bundled command with its legacy components URL, the command resolves it to the dashboard role. The predecessor release proof checks the running dashboard's database sessions and verifies that the installation settings are unchanged.

## Project Structure

```text
specs/944-dashboard-database-role/   spec.md, plan.md, tasks.md
apps/dashboard/sql/migrations/001-dashboard-reader.sql
scripts/{db-prepare.ts,schema-files.ts,release-entry.ts}, scripts/integration/db-prepare.test.ts
apps/cli/src/{domain/state.ts,app/up.ts,adapters/installation-database.ts,main.ts}
apps/cli/test/up.test.ts, apps/cli/test/integration/{installed-release.test.ts,release-upgrade-proof.ts}
docs/architecture/{decisions,studio,distribution}.md, docs/status/build.md, docs/contributing/how-we-work.md
apps/cli/AGENTS.md, apps/dashboard/AGENTS.md
```

## Complexity Tracking

None.
