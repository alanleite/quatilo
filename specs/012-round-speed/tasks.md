# Tasks: Fast rounds, explained by the workspace

**Input**: [spec.md](./spec.md), [plan.md](./plan.md)

## Phase 1: The round's request (US1, P1)

- [x] T001 [US1] `apps/studio/src/domain/workspace.ts`: optional `instructions` path in `studio.yaml`, refused when absolute, with `..` or a backslash; tests in `apps/studio/test/domain/`
- [x] T002 [US1] `Workspace.text(path)` in `apps/studio/src/ports.ts`, the folder adapter, the fake and the contract suite (`apps/studio/src/testing/workspace.*`)
- [x] T003 [US1] `apps/studio/src/app/context.ts`: `readOptions` reads the named text each time; an unreadable file is a workspace problem
- [x] T004 [US1] `apps/studio/src/domain/round.ts`: remove `instructions()`; request gains `files` and `output`; instructions are the text and the JSON
- [x] T005 [US1] Tests through the API on fakes: instructions with and without text, edited text, missing file fails the round, file paths in the request (`apps/studio/test/app/rounds.test.ts`)

## Phase 2: The example workspace (US2, P1)

- [x] T006 [US2] On the bet-cycle workspace of spec 013: write `examples/workspace/round.md`, name it in `studio.yaml`, rewrite each skill to the text model
- [x] T007 [US2] `apps/studio/test/example-workspace.test.ts`: the round text exists

## Phase 3: The Runner's waits (US3, P2)

- [x] T008 [US3] `apps/runner/src/app/run-step.ts` and `adapters/opencode-session.ts`: the new intervals and the settle span
- [x] T009 [US3] `apps/runner/test/app/wait.test.ts` and `start.test.ts`: times on the fake clock; the adapter's 200 ms stability runs against the real image in the agent-session contract, which proves readiness but not the interval

## Phase 4: Who holds the round (US4, P2)

- [x] T010 [US4] `apps/studio/sql/schema.sql`, `RoundItem`, the PostgreSQL store and the fake: `attempt` and `runner`
- [x] T011 [US4] `recordAttemptStart` in `apps/studio/src/domain/decisions.ts`, `run.validated` in `app/handle-fact.ts`; tests for a newer, an older and a foreign attempt
- [x] T012 [US4] `apps/studio/src/domain/view.ts`: the round's `startedAt`, `attempt`, `attemptLimit`, `runner`; API test
- [x] T013 [US4] `apps/studio-web`: API types, fake and fixtures, step page decision and screen; domain and render tests; captures in the disposable browsers

## Phase 5: Measure and document

- [x] T014 `scripts/time-rounds.ts` on the new example workspace with `glm-5.4`; before/after medians in the PR. Done in PR #46.
- [x] T015 Docs: studio.md, runner.md, workspace.md, the 007 contracts, build.md; the staging statements (`alter table quatilo.round_items add column if not exists attempt integer`, `… runner text`) in the PR, to apply before Studio is updated there
- [x] T016 Full `bun run check`, code review (quatilo-review), PR. Done in PR #46.

## Follow-ups from review

- [ ] T017 [follow-up] needs decision: a size limit on the round text at specs/012-round-speed/spec.md FR-002, raised by claude-agent/sonnet (artifact review, round 1); hardening the spec does not ask for
- [ ] T018 [follow-up] needs decision: the request names the Runner's `/run/versions/` layout at specs/012-round-speed/plan.md, raised by claude-agent/sonnet (artifact review, round 1); the layout is the Runner's documented contract, and a different coupling is a design change
- [ ] T019 [follow-up] needs decision: read the round text only when a round starts, not on every decision, at apps/studio/src/app/context.ts, raised by claude-agent/sonnet (code review, round 1); a read per decision is cheap, and changing it is an optimization the spec does not ask for
- [ ] T020 [follow-up] needs decision: the readiness check sleeps 200 ms inside each call, at apps/runner/src/adapters/opencode-session.ts, raised by claude-agent/sonnet (code review, round 1); a different readiness signal is a design change
- [ ] T021 [follow-up] needs decision: a test that `run.validated` for a round no longer writing changes nothing, at apps/studio/test/app/rounds.test.ts, raised by claude-agent/sonnet (code review, round 1); the branch is in the code, beyond the tested ones
