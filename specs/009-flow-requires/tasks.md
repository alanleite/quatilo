---

description: "Tasks for a flow that requires other flows (009)"
---

# Tasks: A flow requires other flows

**Input**: Design documents from `specs/009-flow-requires/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/api-change.md, contracts/workspace-change.md, quickstart.md

**Tests**: Tests cover real behavior and failure paths. Fast tests run with `bun run test:fast`; tests that need PostgreSQL or a process live under `test/integration/`. `bun run check` is the final gate. Browser evidence runs outside the check, in the disposable browsers.

**Organization**: Studio's domain (loading, the start rule, the views), its use cases and tests, the web app, the example workspace, docs, and the evidence.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: Which user story this task belongs to (US1 to US5)

## Path Conventions

- Code follows `docs/architecture/code.md` in `apps/studio` and `apps/studio-web`
- Integration tests run one at a time against the shared development PostgreSQL

---

## Phase 1: Loading flows (Studio domain)

- [x] T001 [US2] `requires` in `flowSchema` and `Flow` (`apps/studio/src/domain/flow.ts`), repeated ids a problem in `parseFlow`; `loadFlows` refuses flows on a cycle with its path, then, until stable, flows that require an id that is not a loaded flow, saying whether the flow is refused or no valid flow has the id (FR-001 to FR-003, research R3)
- [x] T002 [US2] Tests in `apps/studio/test/domain/catalog-flow.test.ts`: unknown id, self-requirement, two- and three-flow cycles, repeated id, requirement on a refused flow (a cascade of two), a valid chain; existing loads keep `requires: []` (SC-002, CI-003)

## Phase 2: The start rule (Studio domain and use cases)

- [x] T003 [US1] `apps/studio/src/domain/requires.ts`: `startRefusal(flow, artifact | null)` in the order of data-model.md (`flow-run-going`, `flow-already-ran`, `requirements-unmet`), `artifactFlows(artifact)` and `startable(flows, artifact)`; `requirements-unmet` and `flow-already-ran` in `errors.ts` and as 409 in `api.ts` (FR-004 to FR-008, FR-007a)
- [x] T004 [US1] `startFlowRun` in `apps/studio/src/domain/decisions.ts` returns `startRefusal`'s refusal (FR-006)
- [x] T005 [US3] `artifactView` adds `flows`; a `startable` view; `readArtifact` in `apps/studio/src/app/operations.ts` reads the flows and answers `startable`, empty when the flows cannot be read (FR-010, FR-011)
- [x] T006 [US1] `apps/studio/src/adapters/postgres-studio-store.ts` reads a flow copy without `requires` as `requires: []` (research R5), with a test in `apps/studio/test/integration/studio-store.contract.test.ts` that stores an old-shape copy and reads it back
- [x] T007 [US1] [US3] `apps/studio/test/domain/requires.test.ts` for the three functions, and `apps/studio/test/app/requires.test.ts` through the API handler on the fakes: refused on a new artifact, without the required flow, while it is going, a second start of the same flow refused, a flow with two requirements naming only the missing one, nothing recorded on each refusal, started once `idea` finished, `requires` in `GET /flows`, `flows` on the list and on one artifact, `startable` agreeing with the start for every flow in each state, on a workspace with a third flow so `requirements-unmet` shows on an existing artifact, and an artifact read with an invalid catalog answering an empty `startable` (SC-001, SC-003, CI-001, CI-002, CI-004)
- [x] T008 [US1] Tests that started a flow twice on one artifact start a second flow: `apps/studio/test/app/idea-flow.test.ts` and `apps/studio/test/integration/concurrency.test.ts` (FR-007a); the 409 status of both new codes is checked through the API in `apps/studio/test/app/requires.test.ts`

## Phase 3: The web app

- [x] T009 [US4] `apps/studio-web/src/domain/api.ts`: `requires` on `Flow`, `flows` and optional `startable` on `Artifact`; `apps/studio-web/src/domain/artifacts.ts`: `startOptions` offers only flows without requirements on a new artifact, noting the ones left out, and on an artifact the `startable` ones, with every other flow and its reason in words naming the flows by name; the finished flows of an artifact; refusal texts for the two new codes in `domain/refusal.ts` (FR-013 to FR-015)
- [x] T010 [US4] `Artifacts.tsx` and `Artifact.tsx`: blocked flows with their reasons, finished flows as tags on each row and on the artifact (FR-014, FR-015)
- [x] T011 [US4] The fake `StudioApi` keeps `requires`, refuses as Studio does and answers `flows` and `startable`; the contract suite's workspace gains a flow that requires `form` (`pair` stays the third flow without requirements), and a test "an artifact says which flows can start, and starting agrees" runs on the fake and on a real Studio (SC-003)
- [x] T012 [US4] `test/domain/artifacts.test.ts` and `test/integration/page.test.tsx` from recorded responses, with fixtures updated (`requires`, `flows`, `startable`) (SC-004)

## Phase 4: Example workspace and docs

- [x] T013 [US5] `examples/workspace/flows/change.yaml` requires `idea`; `apps/studio/test/example-workspace.test.ts` checks it (FR-016)
- [x] T014 [P] Docs: `docs/architecture/studio.md` (the flow, the start, the API table, the refusals), `docs/product/workspace.md` and `docs/product/concepts.md` (a flow requires others; one run per flow on an artifact), `docs/status/build.md` (built; later: running a flow again, artifact labels), spec 007's `contracts/api.md` and `contracts/workspace.md` in place (FR-012)

## Phase 5: Evidence

- [x] T015 The critical invariants' proofs: break each check, see its test fail, restore it; record what ran in the PR
- [x] T016 Walk the app in the disposable browsers against a real Studio with the contract suite's workspace, as quickstart.md says, 1440 and 390 px (SC-005)
- [x] T017 Full `bun run check` with the development database (SC-006) Done in PR #37.

## Follow-ups from review

- [ ] T018 [follow-up] needs decision: if a flow run state other than going and finished is ever added, such as abandoned, `flow-already-ran` would block that flow on the artifact for good; the recommendation is to allow a new run only when the earlier one neither finished nor is running, at apps/studio/src/domain/requires.ts:19, raised by claude-agent/sonnet (code review, round 1); out of scope: no such state exists today
