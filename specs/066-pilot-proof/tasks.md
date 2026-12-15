# Tasks: Pilot proof

**Input**: [spec.md](spec.md), [plan.md](plan.md), [research.md](research.md).

## Phase 1: Setup

- [x] T001 Verify Docker, pinned image and existing synthetic isolation guard in `scripts/synthetic-session/run.ts`.

## Phase 2: User Story 1 — Disposable proof

**Independent test**: Run the documented focused proof with no real provider credentials or shared database.

- [x] T002 [P] [US1] Extend `apps/studio/test/integration/studio.e2e.test.ts` and, if needed, `apps/cli/test/integration/app-up.test.ts` to restart real `quatilo up`, preserve a CLI-created account and API-created artifact, and verify login, logout and password-change revocation.
- [x] T003 [P] [US1] Extend `apps/orchestrator/test/integration/orchestrator.e2e.test.ts` to prove unapproved and unmatched flows start nothing, one matching execution starts, and authorized reruns of finished and cancelled runs carry the note while an unauthorized person is refused.
- [x] T004 [P] [US1] Extend `apps/runner/test/integration/run-step.e2e.test.ts` to prove two independent runs do not share a temporary marker and that successful runs, failed preparation and failed execution clean their run folders.
- [x] T005 [P] [US1] Add sentinel tests for `.env` variants and hard-link and symlink aliases in `apps/runner/test/integration/`, with nested alias protection explicitly pending PR #102 until its fix enters main.
- [x] T006 [US1] Provide a single focused command using `scripts/synthetic-session/run.ts` and `package.json`, with explicit pending dependencies; in `specs/066-pilot-proof/quickstart.md` define stopped-resolution setup, assertions and activation after its change enters main, and explain how to enable the alias test after PR #102.
- [x] T007 [US1] Document prerequisites, command, safety boundaries, cleanup and simulated components in `docs/contributing/how-we-work.md`.
- [x] T008 [US1] Prove CI-001 guard detects an unexpected provider request using a throwaway copy or injected request, verify a supplied database URL is replaced by a disposable one, and record the evidence in `specs/066-pilot-proof/quickstart.md`.

## Phase 3: User Story 2 — Historical evidence and status

**Independent test**: Follow sanitized read-only references and compare each status assertion against the cited records and source.

- [x] T009 [P] [US2] Record sanitized historical facts for PRs #73, #74 and #75 and safe reproduction in `specs/066-pilot-proof/production-evidence.md`, and link it in `docs/contributing/how-we-work.md`.
- [x] T010 [US2] Update `docs/status/releases.md` and `docs/status/build.md` to distinguish proof, current limitations and the approved Pilot/Later scope.

## Phase 4: Verification

- [x] T011 Run the focused proof, verify cleanup after failure and interruption, and record outcomes in `specs/066-pilot-proof/quickstart.md`.
- [x] T012 Run `bun run check:fast`, `bun run check` and full `bun run test:integration` under `/private/tmp/quatilo-integration.lock`; report timing and failures.
- [x] T013 Capture and visually review each changed site page with the disposable browser pool.
- [x] T014 Update all documentation affected by the implementation and record proof limitations in `specs/066-pilot-proof/quickstart.md`.
- [x] T015 While CI is off, before merge run `bun run check` and paste its summarized output into the PR.

## Dependencies and execution order

T001 precedes US1. T002–T005 are independent; T006 depends on them and T007 documents it. T009 can run independently of US1; T010 depends on observed evidence. Verification follows both stories. T015 is a maintainer merge gate; document it in the PR rather than claim it ran immediately before a future merge.

## Phase 5: Convergence

- [x] T016 Remove and report test-owned resources after interruption, including an active Studio journey, per FR-002 and US1/AC1 (partial).
