# Tasks: OpenCode Go usage-limit fallback

**Input**: `specs/023-provider-rate-limit-fallback/spec.md`, `plan.md` and `research.md`

## Phase 1: User Story 1 - Continue after the provider's usage limit

**Goal**: Apply the existing provider fallback to the observed failure.

**Independent test**: A failed main call with the observed error switches once and succeeds on the fallback.

- [x] T001 [US1] Add the observed structured error regression in `apps/runner/test/app/fallback.test.ts` and demonstrate it fails before the fix.
- [x] T002 [US1] Map the observed type to `usage-limit` in `apps/runner/src/domain/provider.ts` and verify the regression passes.
- [x] T003 [US1] Cover failure without an available fallback and failure on the fallback after a `provider.go-limit` switch; preserve unrelated error behavior in `apps/runner/test/app/fallback.test.ts` and `apps/runner/test/domain/provider.test.ts`.

## Phase 2: Verification

- [x] T004 Update `docs/architecture/runner.md` and `docs/status/build.md` and review screenshots of both pages.
- [x] T005 Run `bun run check`, recording the full check summary and credentials model override.
- [x] T006 Run `/speckit.converge` and the required code review after the full check.

## Dependencies & Execution Order

T001 precedes T002, then T003 and T004; T005 and T006 follow implementation. The regression's pre-fix failure proves CI-001. The lead runs the merge gate immediately before merging.
