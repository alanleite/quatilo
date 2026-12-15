# Implementation Plan: Step input review

**Git Branch**: `025-step-input-review` | **Date**: 2026-12-09
**Spec**: [spec.md](spec.md)

## Summary

Studio gates reactions using the current version's fields, and a revision skill
processes submissions into the next version in the same step. The existing
reaction, transaction, round and version structures are expected to suffice,
subject to verification. Update the example
workspace and the reference app so users can send, review and approve answers.

## Technical Context

TypeScript, Bun, PostgreSQL and React are already decided in
`docs/architecture/decisions.md`. Studio owns validation, reactions and rounds;
the Runner executes the configured skill and returns its result and evidence;
the reference client displays Studio's actions; workspace skills write content.
No new technology, port or persistence schema is planned.

Tests use existing domain and fake suites, PostgreSQL integrations, the paid
Runner end-to-end suite, and disposable browser screenshots. Prove CI-001 and
CI-002 by observing their tests fail with the relevant gate or count removed,
then restoring the implementation. The existing 60/480-second check budgets
apply. No staging access or migration is needed.

## Constitution Check

- I: Gate is generic, not tied to the example flows. Pass.
- II: Immutable versions, person-only approval and server decisions remain. Pass.
- III: Approved versions remain the sole basis for later work. Pass.
- IV: Deterministic acceptance and failure-path tests; no development metrics
  imposed on a company. Pass.
- V: Production lifecycle is unchanged. Not applicable.
- VI: Existing Runner boundaries unchanged. Pass.
- VII: All behavior is exposed through the existing API. Pass.
- VIII: Tests and screenshots are reported by what they demonstrate. Pass.
- IX: Existing structures and two skill slots avoid a schema or protocol
  redesign. Pass. Recheck after design: no additional technology or port.

## Project Structure

- `apps/studio/src/domain/`: flow validation, field validation, reaction
  decision and step view. Existing `src/app/` transactional use cases perform
  the decisions.
- `apps/studio-web/src/domain/` and `src/adapters/page/`: action labels,
  progress and approved version display.
- `examples/workspace/`: form-processing and bet-cycle skills, flows and
  `round.md`. Retain separate start and revision slots: forms start immediately
  without AI, existing skills remain focused, and no flow schema change is
  necessary. Explain this choice in the PR.
- Existing `specs/007-studio/contracts/`, product, architecture and status
  pages describe the changed contract.
- Tests in the existing Studio and web fast, contract and integration suites.

**Ports**: None added or changed. If implementation disproves this, update the
plan and both real and fake contract suites before implementation proceeds.

## Complexity Tracking

No constitution violations or new abstractions are planned.
