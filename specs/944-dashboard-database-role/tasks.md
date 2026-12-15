---

description: "Tasks for the dashboard's own read-only database user (944)"
---

# Tasks: The dashboard's own read-only database user

**Input**: `specs/944-dashboard-database-role/spec.md` and `plan.md`

- [x] T001 [US1] `ensureDashboardUser` in `scripts/db-prepare.ts`, in the first and in a migrating preparation (FR-001)
- [x] T002 [US1] Migration `apps/dashboard/sql/migrations/001-dashboard-reader.sql`, listed as `dashboard-001-reader` (FR-002)
- [x] T003 [US1] PostgreSQL tests: SELECT on every table and no write privilege, facts read through row level security, every write refused, a later table readable, read-only sessions, login only with a password (SC-001)
- [x] T004 [US1] CLI: `passwords.dashboard` in `state.json`, `databasePasswords`, the installed dashboard service as `quatilo_dashboard`, with tests (FR-003, SC-002)
- [x] T005 Docs: Decisions, Studio, Distribution, Status, How we work, AGENTS (FR-004)
- [x] T006 Code review rounds (quatilo-review) and `bun run check`
- [x] T009 [US1] Create and read the private password for an existing dashboard during upgrade, with the release upgrade proof (FR-005, SC-004)

## Follow-ups from review

- [ ] T007 [follow-up] needs decision: the dashboard's user can read `quatilo.accounts.password_hash` and `quatilo.session_tokens.token_hash`, which the page masks by column name but the user could read with its password; excluding those columns or tables departs from "SELECT on every table", at apps/dashboard/sql/migrations/001-dashboard-reader.sql:2, raised by claude-agent/sonnet (code review, round 1); a change of the decision
- [ ] T008 [follow-up] needs decision: add operator-controlled password rotation for a dashboard user that already logs in, at scripts/db-prepare.ts (ensureDashboardUser), raised by claude-agent/sonnet (code review, round 1); outside install and upgrade
