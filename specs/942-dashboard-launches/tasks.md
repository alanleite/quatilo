---

description: "Tasks for dashboard executions and launches (942)"
---

# Tasks: Dashboard executions and launches

**Input**: `specs/942-dashboard-launches/spec.md` and `plan.md`

- [x] T001 [US1] [US2] `domain/launches.ts` with tests: execution kinds, resolutions, steps, pulls, filter and counts; launch view, queue place, comparison, checks and breaches, effects, decisions, order (FR-002, FR-003)
- [x] T002 `executions()` and `launches()` on `DevDatabase`, the PostgreSQL adapter and the fake; the stamp part (FR-001, FR-004)
- [x] T003 Contract tests on the fake and on PostgreSQL with a launch seed: reads, stamp, missing table, unreachable database (SC-001)
- [x] T004 `app/read-launches.ts` and the routes, with masking tests (SC-002)
- [x] T005 [US1] [US2] The Executions and Launches tabs
- [x] T006 The artifact list's header note and singular counts (FR-005)
- [x] T007 Docs: How we work (dashboard) and `apps/dashboard/AGENTS.md`
- [ ] T008 Typecheck, lint and fast tests after the last page changes
- [ ] T009 Screenshots in the disposable browsers, reviewed (SC-003)
- [ ] T010 Code review round (quatilo-review), `bun run check`, focused integration

## Follow-ups from review

Code review, one round: openai/gpt-6.1-sol (`ses_d85d51f72ffej2GArQoh6tE5vS`) and claude-agent/sonnet (`ses_d85d519faffeeE81c6ij3aVZk3`). Fixed: pull request links only with `https://` (`httpsUrl`). Not applied: "a going execution with a pending rollout wait shows as going", since the Orchestrator stores a pending wait as a stopped run (`apps/orchestrator/src/domain/merge.ts`, `rolloutWaitChanged`).

- [ ] T011 [follow-up] queue place and holder from the whole `managed_launches` table, not the newest 200, at apps/dashboard/src/domain/launches.ts (launchesView), raised by openai/gpt-6.1-sol
- [ ] T012 [follow-up] show A/B values and their difference as recorded, without assuming a proportion, at apps/dashboard/src/adapters/page/launches-view.ts (comparisonHtml), raised by openai/gpt-6.1-sol
- [ ] T013 [follow-up] say when the 1000 execution facts were cut, at apps/dashboard/src/adapters/page/executions-view.ts, raised by claude-agent/sonnet
