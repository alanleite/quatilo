# Implementation Plan: GitHub merge policy per service

**Git Branch**: `098-github-merge-policy` | **Date**: 2026-12-15 | **Spec**: [spec.md](spec.md)

## Summary

Keep the review wait derived from `reviewDecision`. Add optional `merge.method` to the shared service schema; the Orchestrator carries the choice and intended target branch to the GitHub merge call. Before the existing expected-head write, confirm the pull still targets that branch and validate explicit choices via GitHub repository settings and active rules.

## Technical Context

TypeScript, Bun, Zod and GitHub's existing REST and GraphQL transports. Persist the service policy snapshot with the pull at discovery so subsequent workspace edits apply to later runs; use optional fields in the existing persisted JSON so earlier runs retain their original request behavior. No migrations, direct calls between components or new dependencies.

## Constitution Check

- I–III: Service policy is declarative; human review is required only by the repository. Existing plan verification and merge records remain.
- IV–V: Policy failures block the write; GitHub resolves final eligibility. No new production effects.
- VI–IX: No session access changes. Existing CodeHost adapter and fake, deterministic contracts and targeted evidence suffice.
- No exceptions after design.

## Project Structure

- `packages/contracts/src/domain/workspace/services.ts` and its tests own the strict service declaration.
- `apps/orchestrator/src/domain/merge.ts` and `run.ts` carry service policy through observations and decisions, `src/app/watch-merges.ts` performs the CodeHost action, and `src/adapters/github-code-host.ts` validates and sends the request.
- The existing OrchestratorStore port keeps the pull policy through its PostgreSQL JSON reader and existing fake; the shared store contract exercises persistence and reload.
- Extend the existing CodeHost port in `src/ports.ts`, GitHub adapter, `src/testing/code-host.fake.ts`, `src/testing/code-host.contract.ts`, both existing contract test entry points and the GitHub stand-in. Retain the expected-head guard and uncertain outcome handling.
- Product Workspace explains where the company requires reviews; Orchestrator Architecture explains review decisions and the permissions and checks for explicit methods. Update Build status and `specs/016-orchestrator/contracts/code-host.md`, `specs/015-runner-repositories/contracts/workspace-services.md`.

## Complexity Tracking

None.
