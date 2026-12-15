# Tasks: Studio web app parity with the Studio API

**Input**: [spec.md](./spec.md), [plan.md](./plan.md), [research.md](./research.md), [contracts/web.md](./contracts/web.md)

All paths are under `apps/studio-web/` unless they start with `docs/`, `specs/` or `/`.

## Phase 1: Port (FR-001)

- [x] T001 Add `ArtifactSummary`, `ArtifactPage`, `ListQuery` and `ArchiveFilter` to `src/domain/api.ts`
- [x] T002 Add `artifactList`, `listUpdates` and `downloadVersionFile` to `src/ports.ts`
- [x] T003 Implement them in `src/adapters/http-studio-api.ts`, with `event: ready` read as `open`
- [x] T004 Implement them in `src/testing/studio-api.fake.ts`: filters, needs me from the fake's steps, order, limit, cursor, and a collection signal on every change
- [x] T005 Extend `src/testing/studio-api.contract.ts` for each filter, paging without repeats, a refused query, the collection stream's ready and changed, and a version file download and its refusal; seed what the real run needs in `test/integration/studio-api.contract.test.ts` and `test/integration/http-contract.test.ts`

## Phase 2: Lists and Home (US1, US2; FR-002 to FR-007, FR-010)

- [x] T006 Write `src/domain/artifact-list.ts`: filters to query, address search round trip, next page without repeats, signal decision, summary rows and names, Home's waiting items and progress from summaries; tests in `test/domain/artifact-list.test.ts`
- [x] T007 Carry filters in the artifacts route and read `#/archived` as Archived in `src/domain/route.ts`; tests in `test/domain/route.test.ts`
- [x] T008 Make `src/adapters/page/follow.ts` follow any stream; adjust `follow-hook.ts`; CI-002 test in `test/integration/follow.test.ts`
- [x] T009 Write the list's sequences in `src/adapters/page/list.ts` and its hook in `Artifacts.tsx`: pages, cursor, one `updatedSince` per first page, one restart on a refused cursor, collection stream, reread or notice; tests on the fake in `test/integration/list.test.ts` that Load more with `changed=7d` sends the first page's instant and that a refused first page keeps the rows
- [x] T010 Rewrite the artifacts list in `src/adapters/page/screens/Artifacts.tsx` with the filter bar, rows, Load more, Unarchive and the changed notice; fold `Archived.tsx` into it and keep `ArchivePanel`
- [x] T011 Move Home in `src/adapters/page/screens/Home.tsx` onto the needs-me and active lists and the collection stream; remove `followHome` from `src/adapters/page/start.ts`; CI-001 tests on the fake in `test/integration/list.test.ts` and on the rendered Home in `test/integration/cycle-page.test.tsx`, with the number of step and activity reads; a test that more than five pages of needs-me work shows the note and its link, and that the live indicator leaves live while the stream is down
- [x] T012 Update `test/integration/page.test.tsx` and `cycle-page.test.tsx` for the new screens and their failure paths

## Phase 3: Files (US3; FR-008, FR-009)

- [x] T013 Write `src/domain/library.ts`: history entry and size in words; tests in `test/domain/library.test.ts`
- [x] T014 Use it in `src/adapters/page/screens/Library.tsx`, passing the artifact's flow runs
- [x] T015 Make version files downloadable through `src/adapters/page/files.tsx` in `src/adapters/page/screens/Step.tsx` and `Version.tsx`

## Phase 4: Docs and proof (FR-011, SC-004)

- [x] T016 Update `docs/status/build.md`, `apps/studio-web/AGENTS.md` and `specs/008-studio-web/contracts/web.md`
- [x] T017 Write the parity report for the app team, outside the repository
- [x] T018 Run `bun run check`, the integration suite under the integration lock, and capture each changed screen in a disposable browser against a disposable `quatilo up`; record them in `specs/070-studio-web-parity/evidence.md`
- [x] T019 Prove CI-001 and CI-002 fail without their behavior, then restore it

- [x] T021 After rebasing on spec 061, take its stopped executions on Home from the versioned list's `stoppedExecutions` and `executionStopped`, add the Stopped executions filter to the list, and adapt its tests (FR-012)

## Follow-ups from review

- [ ] T020 [follow-up] needs decision: coalesce Home's page, step and activity reads when collection signals arrive in bursts at specs/070-studio-web-parity/plan.md (Design 4), raised by claude-agent/sonnet (artifact review, round 1); a new mechanism beyond the plan
