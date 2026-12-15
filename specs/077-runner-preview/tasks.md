# Tasks: Runner session previews

## Phase 1: Setup

- [x] T001 Reserve the worktree and record the approved behavior in `docs/architecture/runner.md` and `specs/077-runner-preview/`.

## Phase 2: Foundational contracts

- [x] T002 [US1] Add valid, omitted and refused declarations to `packages/contracts/test/{runner-step,read}.test.ts`; define `data-model.md SessionStep.preview` in `packages/contracts/src/domain/runner/step-request.ts`, wire it into `packages/contracts/src/domain/types/session-run.ts` and export the schema from `packages/contracts/src/index.ts`. Regenerate `packages/contracts/schemas/`.

## Phase 3: Inspect the app during the session

- [x] T003 [US1] Exercise workspace declarations and queued requests in `apps/orchestrator/test/domain/{workspace,next-step}.test.ts` and snapshots in `apps/orchestrator/src/testing/orchestrator-store.contract.ts`. Preserve the field in `apps/orchestrator/src/domain/{workspace,request}.ts` and `apps/orchestrator/src/adapters/postgres-orchestrator-store.ts` (FR-001).
- [x] T004 [US1] Cover enabled, absent and refused requests in `apps/runner/test/domain/{config,request,container-spec}.test.ts` and failed-start and cancellation cleanup in `apps/runner/test/app/run-step.test.ts`. Implement `data-model.md RunnerConfig.previewHost` and `data-model.md ContainerSpec.preview` in `apps/runner/src/domain/{config,request,container-spec}.ts`, and pass the declaration from `apps/runner/src/app/run-step.ts` (FR-002, FR-004, SC-002).
- [x] T005 [US1] Extend `apps/runner/src/testing/containers.contract.ts` and its fake for declared and omitted bindings. In `apps/runner/test/integration/containers.contract.test.ts`, exercise multiple ports, concurrent attempts, injected URLs with precedence over inherited values, unavailable mapping and a failed handoff, HTTP access and removal on real Docker. Use loopback at the adapter boundary for portable tests and run the real LAN proof on a Linux Docker host. Exercise removal of an orphan with a published binding in `apps/runner/test/integration/clean-up.test.ts`. Mutate reserved-port validation, the host bind and cleanup separately to prove the checks catch CI-001 and CI-002, then restore them (FR-002–FR-004, SC-001–SC-003).
- [x] T006 [US1] Publish and verify `data-model.md PreviewBinding.url` in `apps/runner/src/adapters/docker-containers.ts`; hand off the URL assignments before the original entrypoint runs, leaving the no-preview path unchanged (FR-002–FR-004).

## Phase 4: Verify and document

- [x] T007 Update `docs/architecture/runner.md`, `docs/architecture/orchestrator.md`, `docs/product/workspace.md`, `docs/status/build.md` and `specs/016-orchestrator/contracts/{session,workspace}.md`. Update only the test-devices skill in the separate workspace repository (FR-005).
- [x] T008 Run the focused Docker and PostgreSQL integration tests in `quickstart.md`, show effective access from a disposable Chrome browser and verify cleanup, then visually verify affected site pages and run `check:fast` (SC-001–SC-003).

After convergence, run `check` and the required code review before opening both PRs.

## Follow-ups from review

- [ ] T009 [follow-up] needs decision: Check LAN address assignment separately before attempting Docker startup, at `data-model.md:6`, raised by `claude-agent/sonnet` (artifact review, round 1); this adds a host-interface probe beyond Docker's binding check.
- [ ] T010 [follow-up] needs decision: Consider opt-in support for CGNAT or a private mesh address outside RFC 1918, at `apps/runner/src/domain/config.ts:32`, raised by `claude-agent/sonnet` (code review, round 1); the approved bind contract is RFC 1918.
