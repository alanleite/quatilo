---

description: "Tasks for the Studio web app showing the cycle (014)"
---

# Tasks: The Studio web app shows the cycle

**Input**: `specs/014-app-cycle-view/spec.md`, `plan.md` and `contracts/navigation.md`

**Tests**: Fast tests with `bun run test:fast`; render tests under `apps/studio-web/test/integration/`; `bun run check` is the final gate. Captures run outside the check, in the disposable browsers.

## Phase 1: Domain

- [x] T001 [US1] The navigation file's checks and the fallback, `readNavigation` and `resolveNavigation` in `apps/studio-web/src/domain/navigation.ts`, with tests in `test/domain/navigation.test.ts`: a valid file, text that is not JSON, each shape problem, an unknown key, a bad stage or section id, a flow in two stages, a journey flow or board pair twice, an empty label, a `maxWords` that is not a positive integer, a missing flow, step and field, a refused flow, a coming stage with a board (FR-001, FR-002)
- [x] T002 [US1] Stage of an artifact, counts and Home's open steps in `src/domain/cycle.ts`, with tests: no flow run, a flow no stage names, finished with the next not started, a refused step read, reacted and not reacted (FR-004, FR-005)
- [x] T003 [US2] Journey and next action in `src/domain/cycle.ts`, with tests for finished, running, can start, blocked with the missing flows, a flow run going, other flows, retry, writing, start and nothing left (FR-006)
- [x] T004 [US3] Board columns, Other steps, the Finished column (next journey flow, end of the journey, a flow outside it) and sections in `src/domain/cycle.ts`, with tests (FR-007)
- [x] T005 [US4] Title, the title cache (finished titles kept, others read again, emptied for another account) and meter in `src/domain/cycle.ts`, with tests: finished snapshot, read-only value, own input, history, none, cut at 80; thin, long, no value, minutes rounded up (FR-008, FR-010)
- [x] T006 [US5] How it works rows in `src/domain/cycle.ts`, with tests (FR-009)
- [x] T007 Routes in `src/domain/route.ts` and `test/domain/route.test.ts`, and which start buttons show, a flow that requires others hidden (contracts/navigation.md)

## Phase 2: Page

- [x] T008 [US1] The navigation file `src/adapters/page/navigation.json` with the cycle's ids, and the cycle fixtures in `src/testing/cycle-fixtures.ts`; a test in `test/integration/cycle-page.test.tsx` that the shipped file resolves against the cycle fixtures and falls back on today's example flows
- [x] T009 [US1] App: flows and artifacts per route change, the title cache per account through T005's function, emptied on sign-out and for another account, a loading state until the flows arrive, the resolved navigation in the context (`App.tsx`, `studio.tsx`, `main.tsx`)
- [x] T010 [US1] Shell: the cycle's sidebar with the primary action, or today's (`shell.tsx`), with render tests: stages in order, Downstream not clickable, primary action shown or hidden, loading
- [x] T011 [US1] Home screen (`screens/Home.tsx`) and render tests, cycle and generic, and a stage or section that does not exist; the start of a flow from the primary action, a stage button or the journey, opening the first step or showing Studio's refusal, in one sequence tested on the fake in `test/integration/`
- [x] T012 [US2] Journey on the artifact screen (`screens/Artifact.tsx`) and render tests, with the start of the next flow
- [x] T013 [US3] Board and section screens (`screens/Board.tsx`) and render tests, with the start button
- [x] T014 [US4] Step screen: eyebrow, journey in the sidebar, meter (`screens/Step.tsx`); today's tests unchanged, new render tests
- [x] T015 [US5] How it works (`screens/HowItWorks.tsx`) and render tests
- [x] T016 Styles: `cz-init-row`, `cz-segmented`, `cz-stat` in `styles/components.css`; `styles/cycle.css`

## Phase 3: Docs and evidence

- [x] T017 Docs: `apps/studio-web/AGENTS.md`, the web app in `docs/architecture/studio.md` (Studio API), `docs/status/build.md`
- [x] T018 Walk the flows in the disposable browsers against `quatilo up` at 1440 and 390 px and review the captures (SC-003)
- [x] T019 Code review round (quatilo-review) and `bun run check`; the pull request lists the mockup screens implemented, partly or left out, and why
- [x] T023 After spec 013 merged: the navigation file checked against `examples/workspace` (every flow, step and the title's first field `seen` exist; the meter on `fix.describe`, now a form with no AI field, removed), the board's columns narrowed to fit seven at 1440 pixels, and `idea` then `bet` walked once in the disposable browsers against `quatilo up` with that workspace

## Follow-ups from review

- [ ] T020 [follow-up] needs decision: reload the navigation file without restarting the app, and take an artifact's title from another source than the step's history at specs/014-app-cycle-view/contracts/navigation.md, raised by claude-agent/sonnet (artifact review, round 1); a design choice beyond the spec
- [ ] T021 [follow-up] needs decision: cache titles beyond finished steps, or paginate Home's open steps, if the pilot grows past tens of artifacts at specs/014-app-cycle-view/plan.md:21, raised by claude-agent/sonnet (artifact review, round 2); not needed at pilot scale
- [ ] T022 [follow-up] needs decision: read the flows, artifacts and titles again only when the artifact's title step changed, not on every change signal of the artifact screen, at apps/studio-web/src/adapters/page/screens/Artifact.tsx, raised by claude-agent/sonnet (code review, round 1); fine at pilot scale
