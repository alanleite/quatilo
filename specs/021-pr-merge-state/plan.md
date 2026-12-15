# Implementation Plan: Pull request readiness

**Branch**: `021-pr-merge-state` | **Date**: 2026-12-08 | **Spec**: [spec.md](spec.md)

**Approval**: Alan explicitly approved option A and the complete state mapping and precedence in [plan-proposal.md](plan-proposal.md), on 2026-12-08, and authorized implementation.

## Summary

The Orchestrator's GitHub adapter stops reading check runs, retains the commit-status read, and maps the pull request's aggregate readiness to the existing code-host observation. The domain remains the owner of failure, update, waiting and merge decisions. The approved mapping, tradeoff and precedence are in [plan-proposal.md](plan-proposal.md).

## Technical Context

- TypeScript and Bun; existing dependencies only; no storage change.
- GitHub REST adapter, existing CodeHost port, fake and contract suite; local stand-in, never real GitHub or staging in tests.
- Unknown aggregate values must hold; failed commit statuses still fail, branch update and conflict precedence remain as today.
- Fast domain tests and adapter contract/integration tests cover all states, malformed and failed reads, status pagination and precedence. Full `bun run check` is required.
- CI-001: test that unknown, null and unrecognized states with `mergeable: true` never merge; temporarily disable readiness guard and show the test fails. CI-002: existing approval and head-bound merge tests must fail when their guards are removed, restored afterward.
- macOS/Linux; no new performance requirement; status read pagination is unchanged.

## Constitution Check

- I: pass; no company-specific workflow.
- II–III: pass; existing approval gates and records remain.
- IV: pass; unknown is not success and deterministic failure-path tests cover all states.
- V: pass; GitHub branch protection remains authoritative at merge, head binding remains.
- VI: pass; no change to sessions or secrets; token needs no Checks permission.
- VII: pass; code host stays behind its existing vendor-neutral port.
- VIII: pass; local stand-in proves adapter behavior, not GitHub's actual state semantics; staging validation is left to the lead.
- IX: pass; no new component, technology or dependency.

The Orchestrator owns every changed behavior. The checks pass before and after this design; no exception.

## Project Structure

- `apps/orchestrator/src/adapters/github-code-host.ts`: PR and status mapping, with no check-runs request.
- `apps/orchestrator/src/domain/merge.ts`: only if the existing observation needs an explicit readiness value.
- `apps/orchestrator/src/testing/code-host.fake.ts` and `code-host.contract.ts`: update only as the changed port demands.
- `apps/orchestrator/test/integration/github-stand-in.ts`, `code-host.contract.test.ts`: adapter and shared port behavior.
- `apps/orchestrator/test/`: domain and fake tests for readiness and precedence.
- `specs/016-orchestrator/contracts/code-host.md`, `docs/architecture/orchestrator.md`, `docs/status/build.md`: update affected contract and pages.

The changed CodeHost port is declared in `apps/orchestrator/src/ports.ts`; real adapter `src/adapters/github-code-host.ts`, fake `src/testing/code-host.fake.ts`, suite `src/testing/code-host.contract.ts`, tests `test/code-host.contract.test.ts` and `test/integration/code-host.contract.test.ts`. Application use cases are not changed unless the existing port requires it.

## Complexity Tracking

None.
