# Tasks: GitHub App identity

**Input**: [spec](spec.md), [plan](plan.md), [research](research.md), [data model](data-model.md) and [authentication contract](contracts/authentication.md).

## Phase 1: Foundation

- [x] T001 Create `packages/github-auth/` workspace, `AGENTS.md`, package declarations and testing export, respecting `docs/architecture/code.md`.
- [x] T002 Write failing provider contract tests and fake in `packages/github-auth/src/testing/`, `packages/github-auth/test/` and `packages/github-auth/test/integration/`, including the constraints in `data-model.md`.
- [x] T003 Implement provider port, pure validation, fake and GitHub adapter in `packages/github-auth/src/`, including JWT signing, trust boundaries, safe error values, expiry and concurrent renewal.

## Phase 2: User Story 1 — App identity

**Independent test**: controlled installation authenticates Runner remote Git, PR operations and Orchestrator operations.

- [x] T004 [US1] Add failing app configuration, exact standalone `code.app` fields, key-path, lookalike host, userinfo, port, HTTP, untrusted API and SSH remote validation tests in `apps/runner/test/domain/` and `apps/runner/test/integration/`.
- [x] T005 [US1] Implement Runner App configuration and key isolation in `apps/runner/src/domain/config.ts`, `apps/runner/src/domain/code.ts` and `apps/runner/src/main.ts`.
- [x] T006 [US1] Extend Runner Repositories and CodeHost contract and stand-in tests in `apps/runner/src/testing/` and `apps/runner/test/integration/` to verify each Git subprocess receives the current provider credential only via environment, never argv or URL, including redirect rejection, auth failure, redacted errors and no uncertain-write replay. Successful local bare operations alone do not prove HTTPS authentication.
- [x] T007 [US1] Inject the Runner's provider into `apps/runner/src/adapters/git-repositories.ts` and `apps/runner/src/adapters/github-code-host.ts`, preserving unknown-effect handling.
- [x] T008 [US1] Add Orchestrator authentication settings, untrusted endpoint, resolved key placement and required-review merge refusal tests in `apps/orchestrator/test/domain/` and `apps/orchestrator/test/integration/`; refusal is a value without replay or token fallback.
- [x] T009 [US1] Compose an independent provider in `apps/orchestrator/src/main.ts`, validate configuration in `apps/orchestrator/src/domain/`, and connect its existing CodeHost adapter after 026 lands.
- [x] T010 [US1] Add App `.env` to `code.app` mapping tests to `apps/cli/test/up.test.ts` and Orchestrator app-mode `quatilo up` integration coverage, and implement passing identifiers and key path to Runner in `apps/cli/src/domain/state.ts` and `apps/cli/src/app/up.ts`.

## Phase 3: User Story 2 — Renewal and failures

**Independent test**: controlled time and failure responses show renewal, concurrency, fail-closed behavior and no secret or uncertain-effect replay.

- [x] T011 [US2] Before T003, extend T002's provider tests for refresh, shared concurrent failures, signing, clock skew, malformed or short token, denial, unavailable host, key replacement at refresh, untrusted endpoints, redirects and JWT destination in `packages/github-auth/test/integration/`.
- [x] T012 [US2] Before T007 and T009, write failing tests for redaction of keys, JWTs and tokens from Git/API diagnostics, sessions, results, facts and evidence in Runner and Orchestrator test suites.
- [x] T013 [US2] Before T007 and T009, write failing tests for cache invalidation after 401, refresh on the next operation, denied repository and lost response without automatic replay in `apps/runner/test/integration/` and `apps/orchestrator/test/integration/`.

## Phase 4: User Story 3 — Existing PAT

**Independent test**: existing fine-grained token configuration continues to work and no App failure selects it.

- [x] T014 [US3] Before T005, T009 and T010, test existing PAT, no mode, and rejected incomplete or mixed configurations in Runner, Orchestrator and CLI test suites.
- [x] T015 [US3] Preserve existing token behavior in `apps/runner/src/adapters/`, `apps/orchestrator/src/` and `apps/cli/src/`, without fallback.

## Phase 5: Completion

- [x] T016 Update `docs/architecture/`, `docs/status/build.md`, affected `AGENTS.md`, `examples/workspace/` and relevant prior contracts, leaving 026's review policy alone.
- [x] T017 For CI-001, CI-002 and CI-003 in `spec.md`, deliberately break each behavior, record its corresponding failing deterministic test, restore it and rerun.
- [x] T018 Run `bun run docs:check` and visually review screenshots of every changed site page.
- [x] T019 Run `/speckit.converge`, full `bun run check` with the approved test credentials and model override, and the two-model code review; address findings under `quatilo-review`.
- [x] T020 Open a PR without merging; include checks, review results, evidence, multiple-installation limitation and outstanding live proof. Done in PR #58.
- [ ] T021 Request the operator-provisioned App and private key through the lead, then perform and report the separate real App proof without changing staging.

## Dependencies

T001, T002 and T011 precede T003. After foundation, write T004, T006, T008, T012, T013 and T014 as failing tests before implementing T005, T007, T009, T010 and T015. T009 and overlapping documentation must follow 026 landing and `bun run feature:sync`. T016–T019 precede the PR; T021 requires the lead's credentials.

## Follow-ups from review

- [ ] T022 [follow-up] needs decision: enforce owner-only key file permissions; raised by Sonnet (artifact review, rounds 1 and 2); additional hardening beyond the approved credential design.
- [ ] T023 [follow-up] needs decision: additional control-character filtering and Git credential-channel or hook hardening beyond the existing secret-isolation requirements; raised by Sonnet (artifact review, rounds 1 and 2); added hardening outside the review's fix limit.
- [ ] T024 [follow-up] needs decision: introduce backoff after rate-limited token exchanges; raised by Sonnet (artifact review, round 2); added behavior outside approved scope.
- [ ] T025 [follow-up] needs decision: prevent a late 401 for an older token from invalidating a newer cached token in `packages/github-auth/src/ports.ts`, raised by Sonnet (code review, round 2); distinguishing rejected token generations changes the provider contract.
- [ ] T026 [follow-up] needs decision: limit GitHub response sizes in the HTTP adapters, raised by Sonnet (code review, round 2); additional hardening outside the approved plan.
