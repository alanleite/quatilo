---

description: "Tasks for the dashboard reading Studio's facts (017)"
---

# Tasks: The dashboard reads Studio's facts

**Input**: `specs/017-dashboard-studio-facts/spec.md` and `plan.md`

**Tests**: Fast tests with `bun run test:fast`; the `DevDatabase` contract on PostgreSQL under `test/integration/`; `bun run check` is the final gate. Screenshots run outside the check, in the disposable browsers.

## Phase 1: Domain

- [x] T001 [US1] `studioNamesOf` and `studioStoryOf` in `apps/dashboard/src/domain/studio-facts.ts`, with tests for every Studio fact type, names, ties and unexpected payloads (FR-001 to FR-003)
- [x] T002 [US2] Artifact in `TimelineFilter` and `TimelineRun`, `factMatches` and `filterOptions`, with tests (FR-005)

## Phase 2: Page

- [x] T003 [US1] Events table rows, chips and the "By" column from the story in `client.ts`; `translate="no"` in `page.html` (FR-004, FR-006)
- [x] T004 [US2] Artifact select and flow run labels in the filters

## Phase 3: Contract, docs and evidence

- [x] T005 [US1] Studio seed validated by `@quatilo/contracts`, read back and described in the `DevDatabase` contract suite (SC-002)
- [x] T006 Docs: How we work (dashboard) and `apps/dashboard/AGENTS.md`
- [x] T007 Screenshots in the disposable browsers, reviewed
- [x] T008 Code review round (quatilo-review) and `bun run check`

## Follow-ups from review

- [ ] T009 [follow-up] needs decision: the list of Studio fact types in `isStudioFact` must grow by hand when Studio adds a fact type; reading the owners from `@quatilo/contracts` would keep it current, at apps/dashboard/src/domain/studio-facts.ts:68, raised by claude-agent/sonnet (code review, round 2); out of scope, since the domain would take a runtime dependency the plan does not have
- [ ] T010 [follow-up] needs decision: a test of the page script for the artifact select, at apps/dashboard/src/adapters/page/client.ts, raised by claude-agent/sonnet (code review, round 2); out of scope, since the dashboard tests its decisions in the domain and the page only by screenshots
