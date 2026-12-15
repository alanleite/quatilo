---

description: "Tasks for the dashboard installation view (943)"
---

# Tasks: Dashboard installation view

**Input**: `specs/943-dashboard-installation/spec.md` and `plan.md`

- [x] T001 [US1] [US2] `domain/installation.ts` with tests: settings, versions, journals, plugins, health targets, history, masking
- [x] T002 [US1] `InstallationFolder` port, adapter, fake and contract suite with fast and integration tests (FR-001, FR-002)
- [x] T003 `app/read-installation.ts` with tests (FR-003)
- [x] T004 [US1] [US2] `page/installation-view.ts`
- [x] T005 Shipped with 942 in one pull request: the Installation tab in `client.ts` and `page.html`, `/api/installation` and `DASHBOARD_DATA` in `main.ts`
- [x] T006 Docs: How we work (dashboard) and `apps/dashboard/AGENTS.md`
- [ ] T007 Typecheck, lint, fast tests and the integration contract
- [ ] T008 Screenshots with a disposable data folder and without one (SC-003)
- [ ] T009 Code review round (quatilo-review) and `bun run check`

## Follow-ups from review

Code review, one round, with 942. Fixed: package names that could leave `node_modules` (`isPackageName`), and adapter tests for a linked `installation.json`, an oversized journal and a `current` outside `versions/`, with no health probe.

- [ ] T010 [follow-up] list health addresses that are not loopback as not probed instead of dropping them, at apps/dashboard/src/domain/installation.ts (healthTargetsOf), raised by claude-agent/sonnet
