---

description: "Tasks for dashboard artifacts, library and mockups (941)"
---

# Tasks: Dashboard artifacts, library and mockups

**Input**: `specs/941-dashboard-artifacts/spec.md` and `plan.md`

- [x] T001 [US2] [US3] [US4] `domain/artifacts.ts`: rows, `artifactIdOf`, masking, `libraryView`, `flowRunsView`, `mockupsOf`, `artifactMatches`, with tests (FR-002, FR-003)
- [x] T002 [US1] `artifacts()` and `artifact(id)` on `DevDatabase`, the PostgreSQL adapter and the fake; the stamp part for Studio's tables (FR-001, FR-005)
- [x] T003 Contract tests on the fake and on PostgreSQL with a library seed: list, one artifact, unknown id, stamp changes, missing table, unreachable database (SC-001)
- [x] T004 `app/read-artifacts.ts` and the routes, with tests of refusal, masking and problems (SC-002)
- [x] T005 [US1] [US2] [US3] [US4] The Artifacts tab, list and detail, mockup previews with pins (FR-004)
- [x] T006 Docs: How we work (dashboard) and `apps/dashboard/AGENTS.md`
- [x] T007 Screenshots in the disposable browsers, reviewed (SC-003)
- [x] T008 Code review rounds (quatilo-review) and `bun run check`

## Follow-ups from review

- [x] T009 [follow-up] decided by the lead on the maintainer's behalf: the header note was added in spec 942 and per-version counts stay "at least N"; was: needs decision: say in the list's header that search and filters cover the newest 200 artifacts, and read per-version comment counts with an aggregate instead of marking them "at least" when the newest 500 comments were cut, at apps/dashboard/src/adapters/page/artifacts-view.ts and apps/dashboard/src/adapters/postgres-dev-database.ts (artifact), raised by claude-agent/sonnet and openai/gpt-6.1-sol (code review, rounds 1 and 2); a new read
- [ ] T010 [follow-up] needs decision: anchor the integration setup's schema rename to schema-qualified names only, at apps/dashboard/test/integration/setup.ts, raised by claude-agent/sonnet (code review, round 2); hardening of a test helper
