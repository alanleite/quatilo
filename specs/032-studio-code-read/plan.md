# Implementation Plan: Studio rounds read service code

**Branch**: `032-studio-code-read` | **Date**: 2026-12-09 | **Spec**: [spec.md](spec.md)

## Summary

Studio passes a step's optional service selection in the existing work request. Runner resolves and prepares those services at their base heads, mounts each read-only, and continues collecting artifact files without publishing code.

## Technical Context

TypeScript, Bun, Zod, Git, PostgreSQL and Docker are already decided. Use the existing shared event contract and Runner repository port; no new dependency. Fast domain and use-case tests cover behavior and failures. The existing Repositories contract suite on both the fake and local Git checks base preparation; no new heavy integration test.

**Critical invariant CI-001**: A fast Runner use-case test checks read-only mounts and no commit, push or pull request. Extend the existing Docker `run-as-user` test to check effective write refusal and the Git contract to check metadata and credential exclusion. Deliberately break the mount and publishing guards independently and record failing tests, then restore them.

## Constitution Check

- I, II, III: Pass; access is step configuration, without changing approval or execution.
- IV, VIII: Pass; deterministic success and failure tests and evidence, with mutation proof for CI-001.
- V: Not applicable; no production rollout or irreversible effect.
- VI: Pass subject to evidence from the existing Docker test and Git contract: least access, read-only mounts and credentials outside the session.
- VII: Pass; no vendor or API boundary change.
- IX: Pass; existing ports and cache, no new dependency.

The same checks pass after design. Studio owns the flow declaration and round request; Runner owns validation, preparation, isolation and reporting; contracts owns the shared request.

## Project Structure

- `packages/contracts/src/domain/runner/step-request.ts`, `src/domain/types/session-run.ts`, schemas and tests: shared access contract.
- `apps/studio/src/domain/flow.ts`, `round.ts` and tests: step declaration and request.
- `apps/runner/src/domain/code.ts`, `layout.ts`, `container-spec.ts`, `src/app/run-step.ts`, `src/main.ts` and tests: resolve, prepare and isolate.
- `docs/product/workspace.md`, `docs/architecture/{studio,runner,decisions}.md`, `docs/status/build.md`, module guidance and contracts: keep current.

**Ports**: Reuse `Repositories.prepare` unchanged with the target's base branch and `from-scratch`; real adapter `apps/runner/src/adapters/git-repositories.ts`, fake and suite in `src/testing/repositories.{fake,contract}.ts`, tests in `test/repositories.contract.test.ts` and `test/integration/repositories.contract.test.ts`. The existing contract suite gains an assertion of that use. No new port.

## Complexity Tracking

None.
