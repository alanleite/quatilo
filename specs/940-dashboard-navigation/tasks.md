---

description: "Tasks for dashboard views, tables and readable events (940)"
---

# Tasks: Dashboard views, tables and readable events

**Input**: `specs/940-dashboard-navigation/spec.md` and `plan.md`

**Tests**: Fast tests with `bun run test:fast`; the `DevDatabase` contract on PostgreSQL under `test/integration/`; `bun run check` is the final gate. Screenshots run outside the check, in the disposable browsers.

## Phase 1: Domain

- [x] T001 [US2] `tableQueryOf`, `orderColumnsOf`, `maskedTablePage` and `likePattern` in `apps/dashboard/src/domain/tables.ts`, with tests (FR-003, FR-004)
- [x] T002 [US3] `readableOf` in `apps/dashboard/src/domain/readable.ts`, with tests (FR-005)
- [x] T003 [US3] `eventFacetsOf` and `eventKeeps` in `apps/dashboard/src/domain/events.ts`, with tests (FR-005)

## Phase 2: Port, adapter, fake and contract

- [x] T004 [US2] `tables()` and `table(query)` on `DevDatabase`, the PostgreSQL adapter and the fake (FR-002)
- [x] T005 [US2] Contract tests: tables listed with counts; rows ordered, searched with literal wildcards, paged, binary as size; unknown table; unreachable database (SC-001)
- [x] T006 [US2] `app/read-tables.ts` and the `/api/tables` and `/api/table` routes

## Phase 3: Page

- [x] T007 [US1] Tabs and hash router; the Runs view as before (FR-001)
- [x] T008 [US2] The Tables view and the row drawer
- [x] T009 [US3] An event's envelope and readable payload with JSON switch and copy; producer chips and type select

## Phase 4: Docs and evidence

- [x] T010 Docs: How we work (dashboard) and `apps/dashboard/AGENTS.md`
- [x] T011 Screenshots in the disposable browsers, reviewed (SC-003)
- [x] T012 Code review rounds (quatilo-review) and `bun run check`

## Follow-ups from review

- [ ] T013 [follow-up] needs decision: a search still matches a plain text column whose value the page masks by its pattern, such as `token=…` inside a diagnostic, so a person could confirm a guess; searching masked values would need a candidate window filtered after masking, at apps/dashboard/src/adapters/postgres-dev-database.ts (table), raised by openai/gpt-6.1-sol and claude-agent/sonnet (code review, round 2); the fix adds a mechanism the plan does not have
- [ ] T014 [follow-up] needs decision: the Tables view counts every table with `count(*)` every 2 seconds while open, which a large table makes costly; an estimate from `pg_class.reltuples` or a slower list refresh would bound it, at apps/dashboard/src/adapters/postgres-dev-database.ts (tables), raised by claude-agent/sonnet (code review, rounds 1 and 2); a design change
- [ ] T015 [follow-up] needs decision: small Tables view refinements: highlight the searched words, keep the chosen table when the `2` key switches back, disable "older rows" before the first answer, at apps/dashboard/src/adapters/page/tables-view.ts and client.ts, raised by claude-agent/sonnet (code review, rounds 1 and 2); new behavior
