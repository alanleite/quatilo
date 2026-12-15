# Implementation Plan: Resolve held rollout executions

**Git Branch**: `096-rollout-resolution` | **Date**: 2026-12-15 | **Spec**: [spec.md](spec.md)

## Summary

Extend the existing Studio resolution request and Orchestrator acknowledgement to both rollout holds. Match a request to the specific rollout hold using its existing causation field. Keep the rollout wait facts and healthy rechecks.

## Technical Context

- TypeScript and Bun; existing PostgreSQL artifact and execution run transactions, contracts and Studio web client. No migrations or dependencies.
- Deterministic domain/API tests, a Studio web render test, and a focused Orchestrator integration journey with disposable PostgreSQL and GitHub stand-in.
- CI-001: the use-case race tests fail without the hold identity comparison or terminal transition. The end-to-end tests independently assert no merge or launch after resolution.

## Constitution Check

- I–III: Existing workspace roles apply; closing an execution neither approves nor executes work and is recorded.
- IV–V: Missing evidence continues to block publication. A resolution is terminal and cannot authorize a production effect.
- VI: Runner isolation is unaffected.
- VII–IX: Studio's existing API is used by the reference app; deterministic tests and current ports suffice.
- After design: no exceptions or new cross-cutting dependencies.

## Project Structure

- Studio's domain admits the request from current facts; `src/app/operations.ts` advertises it through the existing view. Its web app shows the same action and tailored explanation in `ArtifactEvents.tsx`.
- The Orchestrator application reads the current hold fact while locking the execution; `src/domain/resolution.ts` checks it, along with actor, state and roles. Existing watcher revision and state checks prevent a stale observation from reviving a closed run.
- Existing ports: Studio `Facts` and `StudioStore`, Orchestrator `Facts` and `OrchestratorStore`, and the web `StudioApi`. Keep schemas and methods; expose the existing fact ID in Orchestrator `Facts` results through `domain/approval.ts`, `adapters/log-facts.ts`, `testing/facts.fake.ts` and `testing/facts.contract.ts` and their existing fake/PostgreSQL test entry points.
- Update Orchestrator and Studio architecture, Build status and the affected API and fact documentation.

## Complexity Tracking

None.
