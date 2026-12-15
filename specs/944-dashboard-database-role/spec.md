# Feature Specification: The dashboard's own read-only database user

**Feature Directory**: `specs/944-dashboard-database-role`

**Created**: 2026-12-15

**Status**: Implemented; the pull request waits for the maintainer's review

**Input**: Decision of the lead on the maintainer's behalf (translated from Portuguese): "The installed dashboard must read everything, read only. Create, in a migration of the owning package following the project's pattern, a role of its own, `quatilo_dashboard`, with SELECT on every table of Quatilo's schema (including `quatilo.schema_history` and Studio's tables) and no write at all, and make install and upgrade use that role for the dashboard service (password generated and kept like the installation's others). Small pull request right after #138, coordinated with #136, with a test that the role does not write."

## Clarifications

- Q: Where is the user created? → A: In `scripts/db-prepare.ts`, which creates every Quatilo database user. Migrations run as `quatilo_owner`, which cannot create roles. The grants are a migration owned by the dashboard, `apps/dashboard/sql/migrations/001-dashboard-reader.sql`, listed and named `dashboard-001-reader` like the other packages' migrations.
- Q: Tables added later? → A: The migration also sets `quatilo_owner`'s default privileges, so every table the owner creates afterwards is readable by the dashboard's user. A table with row level security also needs a SELECT policy, as `quatilo.facts` gets here.
- Q: Upgrade of an existing installation? → A: An installation with a dashboard from spec 931 keeps its service definition and `state.json` intact. The bundled migration recognizes that installation and generates a private password file beside `state.json`; the bundled dashboard resolves the service's legacy database URL to the dedicated account. Without an existing dashboard service, the database user cannot log in.
- Q: Development database? → A: `bun run db:prepare` without `QUATILO_DASHBOARD_PASSWORD` creates the user unable to log in; `bun run dashboard` keeps using the user `DATABASE_URL` names.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - The installed dashboard reads every table (Priority: P1)

An operator installs Quatilo and opens the dashboard: every table, Studio's and `quatilo.schema_history` included, can be read, and nothing can be written.

**Independent Test**: Against PostgreSQL, the dashboard's user has SELECT and no INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES or TRIGGER on every table of the schema, reads facts through row level security, is refused every write, reads a table a later migration adds, and opens read-only sessions.

**Acceptance Scenarios**:

1. **Given** a prepared schema, **Then** `quatilo_dashboard` can SELECT every table of `quatilo` and write none.
2. **Given** a migration that adds a table later, **Then** the dashboard's user can read it without another grant.
3. **Given** preparation with `QUATILO_DASHBOARD_PASSWORD`, **Then** the user logs in with it and its sessions are read only; **without** it, the user cannot log in.
4. **Given** `quatilo install`, **Then** the data folder keeps a generated dashboard password and the dashboard service connects as `quatilo_dashboard`.
5. **Given** an installation whose dashboard service uses `quatilo_components`, **When** the preceding executable upgrades it, **Then** the unchanged dashboard service connects as `quatilo_dashboard`.

### Edge Cases

- A development data folder from an earlier version has no dashboard password. It continues to run the same development services.
- A cluster that already holds `quatilo_dashboard` is refused for a new installation, like the other Quatilo roles.

## Requirements *(mandatory)*

- **FR-001**: Schema preparation MUST create `quatilo_dashboard` when it is missing, with a password only when given one and `default_transaction_read_only` on.
- **FR-002**: Migration `dashboard-001-reader` MUST grant USAGE on the schema, SELECT on every table and SELECT by default on future tables of `quatilo_owner`, and a SELECT policy on `quatilo.facts`; nothing else.
- **FR-003**: A new installation MUST generate the dashboard's password, keep it in `state.json` and give the dashboard service `quatilo_dashboard`'s URL.
- **FR-004**: The docs that count database users MUST name the fourth.
- **FR-005**: An upgrade MUST switch an existing dashboard service to the dedicated role while preserving the service definition and its readable installation state for recovery.

## Out of Scope *(mandatory)*

- Adding a dashboard service to an installation that has none.
- Changing other users' privileges.

## Deployment Context *(mandatory)*

Each installation's own PostgreSQL on loopback; the dashboard service on loopback with no login; the development database shared by worktrees.

## Critical Invariants *(mandatory)*

- The dashboard's user never writes a Quatilo table.
- No Quatilo user is ever created with a known password on an installation.

## Success Criteria *(mandatory)*

- **SC-001**: The schema preparation tests on PostgreSQL prove FR-001 and FR-002.
- **SC-002**: The CLI tests prove FR-003; the installed release test checks that the service connects as `quatilo_dashboard`.
- **SC-003**: `bun run check` passes.
- **SC-004**: The release upgrade proof verifies the role of the restarted dashboard under an unchanged service definition.
