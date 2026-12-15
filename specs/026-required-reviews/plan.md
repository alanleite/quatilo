# Implementation Plan: Required pull request reviews

**Branch**: `026-required-reviews` | **Date**: 2026-12-09 | **Spec**: [spec.md](spec.md)

## Summary

The Orchestrator observes review decisions separately from merge readiness, pauses the merge timeout during a review wait, records transitions as facts, and resumes the remaining budget afterward. Studio projects those facts and the Runner's existing PR fact; the reference client displays them. Keep the GitHub GraphQL read isolated from authentication work in 027.

## Technical Context

TypeScript and Bun, existing Zod contracts and PostgreSQL; no new dependencies or permissions. Fast domain and fake tests plus integration tests using the GitHub stand-in and PostgreSQL. The real read-only GitHub observation remains a final proof after the review rule and GitHub App exist. For CI-001 and CI-002, tests must be shown to fail when their guarded behavior is removed, then restored.

## Constitution Check

- I: pass, the company's repository controls review.
- II: pass, the person reviews only where required and the Orchestrator merges.
- III: pass, plan approval remains checked before merge.
- IV: pass, unknown observations do not authorize merge; failure and pause paths have deterministic tests.
- V: unchanged; no rollout behavior changes.
- VI: unchanged; secrets remain outside sessions and events.
- VII: pass, existing code-host port and Studio API remain boundaries.
- VIII: pass, simulated and real observations are distinguished.
- IX: pass, reuse existing boundaries and events.

Post-design check: same outcomes; no new cross-cutting technology or dependency.

## Project Structure

- `apps/orchestrator/src/domain/merge.ts`, `run.ts`, `decisions.ts`: pure review-wait transitions and durable timeout bookkeeping; `src/app/watch-merges.ts` observes via the existing port.
- `apps/orchestrator/src/adapters/github-code-host.ts`: isolated GraphQL review-decision read alongside existing REST reads. `src/ports.ts` CodeHost uses domain PullRequest; adapter, `src/testing/code-host.fake.ts`, `src/testing/code-host.contract.ts`, `test/code-host.contract.test.ts` and `test/integration/code-host.contract.test.ts` stay in agreement. Test GraphQL errors, missing fields, head changes and all review decisions in the stand-in.
- `packages/contracts`: Orchestrator review-wait transition fact and schema export; Runner's PR-ready fact remains unchanged.
- `apps/studio/src/domain/artifact-events.ts` and Studio API tests: project the two facts without leaking other payload fields.
- `apps/studio-web`: render projected pull and current review wait, coordinating overlapping files with 025.
- `docs/product`, `docs/architecture`, `docs/status`, the constitution and existing interface contracts: make the approved decision consistent and leave status accurate.

## Critical invariants

Tests show review-required and changes-requested cannot merge, including with elapsed timeout, and that after approval the remaining timeout is preserved. Invalidate each guard temporarily and confirm its test fails, then restore it. Review and check observations must refer to the same head, otherwise treat the observation as unknown.

## Complexity Tracking

No constitution exceptions or new abstractions proposed.
