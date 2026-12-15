# Tasks: Synthetic test harness

**Input**: `specs/035-synthetic-tests/spec.md`, `plan.md`, `research.md`, `data-model.md` and `quickstart.md`.

## Phase 1: Foundation

- [x] T001 Verify locally, without real model calls, internal session networking, host access through the test-only relay and blocked session egress; record evidence in `specs/035-synthetic-tests/research.md`.
- [x] T002 Write failing provider protocol, unexpected-request and isolation guard tests under `apps/runner/test/integration/`, including host sentinel credentials absent from session environment and mounts.
- [x] T003 Implement a local scripted OpenAI-compatible test provider and image based on the pinned OpenCode image under `apps/runner/test/integration/`; record unknown or exhausted interactions in a test-visible mounted file and fail the scenario even if fallback succeeds. Record architecture, compile target and startup smoke test. Build the source-hashed image in `scripts/` before full tests, counting build time in the check budget.
- [x] T004 Create disposable synthetic credentials, a unique internal network per test run and a dual-network relay per test session in `apps/runner/test/integration/setup.ts` and `scripts/`. Test-only Docker command tooling on the PATH of all test-started Runners, including `quatilo up`, substitutes the test image, creates the relay on `docker run` and maps `docker port` to it. Verify other Docker arguments stay unchanged except for the image, network, ownership label and test log mount. Production Runner code is unchanged. Clean up only the test run's labelled resources on failure and interrupt; never use ambient keys.

## Phase 2: User Story 1 — synthetic gate (P1)

**Independent test**: exercise Runner AgentSession, Runner processes and Studio flow against scripted responses without provider keys or real provider access.

- [x] T005 [US1] Adapt `apps/runner/test/fixtures/workspace/opencode.json` and agents/skills to scripted provider responses, maintaining actual tools, children, permission and question behavior.
- [x] T006 [US1] Adapt `apps/runner/test/integration/agent-session.contract.test.ts` to synthetic success, provider failures, fallback, evidence and usage while retaining the shared contract.
- [x] T007 [US1] Adapt `apps/runner/test/integration/run-step.e2e.test.ts` and `apps/runner/test/integration/serve.e2e.test.ts` without dropping meaningful assertions; retain fallback, failure paths and queue behavior.
- [x] T008 [US1] Adapt `apps/studio/test/integration/studio.e2e.test.ts` to synthetic rounds without removing two-person flow and API assertions.
- [x] T009 [US1] Remove the paid ledger in `scripts/paid-requests.ts` and its gate callers; remove provider credential requirements and update affected tests and fixtures.
- [x] T010 [US1] Map all changed scenarios and any lost live-provider proof in `specs/035-synthetic-tests/research.md` before deleting a model-only test.
- [x] T011 [US1] Prove CI-001 by deliberately breaking each provider/egress and ambient credential guard one at a time, with no real provider credentials or reachable provider target, observing the targeted failure, restoring it and recording evidence in `specs/035-synthetic-tests/quickstart.md`.

## Phase 3: User Story 2 — isolation (P1)

**Independent test**: use the real Docker adapter to run actual container access probes and assert mounts, Git/token boundaries, identity and limits.

- [x] T012 [US2] Preserve the real-container probe and assertions in `apps/runner/test/integration/run-step.e2e.test.ts`, plus `apps/runner/test/integration/run-as-user.test.ts` and `containers.contract.test.ts`.
- [x] T013 [US2] Prove CI-002 by making a protected mount writable, observing the probe assertion fail, restoring it and recording evidence in `specs/035-synthetic-tests/quickstart.md`.
- [x] T014 [US2] Verify disposable real PostgreSQL and fail-closed image, relay, network and Docker prerequisites in `scripts/test-database.ts` and `apps/runner/test/integration/setup.ts`, including cleanup and no collisions between concurrent runs.

## Phase 4: Cross-cutting verification

- [x] T015 Update all outdated guidance including `AGENTS.md`, `apps/runner/AGENTS.md`, `apps/studio/AGENTS.md`, `docs/contributing/how-we-work.md`, `docs/status/build.md`, `.opencode/skills/quatilo-verify/SKILL.md` and other affected files; search for `RUNNER_TEST_AI_CREDENTIALS`, `RUNNER_TEST_GO_MODEL` and `paid-requests` and distinguish historical records.
- [x] T016 Run `bun run check` only after the gate is demonstrably synthetic; report results, counts, failures and elapsed time, and review screenshots of each changed site page.
- [x] T017 Complete `/speckit.converge`, two-model code review, address in-scope findings and open a PR without merging; record checks and pending merge-time full check in the PR. Done in PR #68.

## Dependencies and strategy

T001–T004 precede the stories. US1 and US2 share the synthetic image and run together for the full evidence. Documentation and gate follow both. The full check is repeated immediately before merge by whoever merges, as required by `docs/contributing/how-we-work.md`; this work opens a PR only.

## Follow-ups from review

- [ ] T018 [follow-up] high: verify mutation probes cannot reach a real provider or expose real credentials at `specs/035-synthetic-tests/quickstart.md`, found by claude-agent/sonnet (artifact review, round 2); T011 records offline targets, sentinel credentials and one guard disabled at a time for the maintainer to assess.
- [ ] T019 [follow-up] needs decision: consider a separately invoked live-provider smoke test at `specs/035-synthetic-tests/spec.md`, raised by claude-agent/sonnet (artifact review, round 2); live provider verification is outside the synthetic merge gate.
- [ ] T020 [follow-up] needs decision: support an entirely offline cold-cache image build at `scripts/synthetic-session/image.ts`, raised by claude-agent/sonnet (code review, round 1); Bun may download its pinned cross-compile runtime, and offline operation was not in scope.
