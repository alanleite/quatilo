# Implementation Plan: Studio forms and unrestricted continuation

**Git Branch**: `038-studio-form-continue` | **Feature Directory**: `specs/038-studio-form-continue` | **Date**: 2026-12-11 | **Spec**: [spec.md](spec.md)

## Summary

Studio accepts skill-free input steps and steps whose YAML omits `rule`,
independently. A missing rule means one person, any role, and its approval is
exposed as the ordinary approval action. Do not retain the distinction between
an omitted and an explicit rule. Reuse the existing reaction, approval fact and finished-step
snapshots. Skill-driven input review remains unchanged.

## Technical Context

**Language/Version**: TypeScript and Bun, as decided.

**Primary Dependencies**: Existing Zod, React and Bun workspace dependencies;
no new dependency.

**Storage**: PostgreSQL; flow copies and reaction snapshots already exist.
Normalize the omitted rule to the existing effective representation.
No historical migration is required before first release.

**Testing**: Fast domain, API and web-rendering tests with fakes; the existing
PostgreSQL integration and concurrency suites; `bun run check`, synthetic
responses only. Review screenshots of each changed documentation page and
the unchanged Studio web app navigating an artifact with the new step types.

**Critical invariants**: CI-001: skill-driven approval with inputs is refused;
CI-002: exact-version person approval and declared rule cannot be bypassed;
CI-003: counted submitted snapshots reach the next round unchanged. For each,
write a focused test, temporarily break the corresponding guard or data mapping,
record its failure, restore the behavior and rerun it.

**Target Platform**: Existing Studio server and optional web reference client.

**Constraints**: `check:fast` within 60 seconds and full `check` within 480;
no real model or token; do not change Prod, staging or real workspaces.

**Scope**: Flow parsing, Studio's domain decisions and read model, round
requests, contracts, tests and affected documentation. No web app changes.

## Constitution Check

Before and after design:

- I — Pass: each flow chooses skills and its approval rule.
- II — Pass: Continue records one person's exact-version approval; every
  explicit rule still applies and the server decides. A form approval binds
  the immutable version and the person's recorded snapshot.
- III — Pass: execution remains gated by the exact approved plan and existing
  dispatch checks; no automatic or agent approval.
- IV — Pass: deterministic acceptance and failure-path tests, including
  stale writes, competing reactions and the invariant mutation proofs.
- V — Not applicable: no changes to deployment or irreversible effects.
- VI — Pass: no change to Runner isolation or credentials.
- VII — Pass: Studio API enforces actions; clients use the same API. The
  unchanged reference web app's actual limitation is reported in the PR.
- VIII — Pass: synthetic tests and documentation screenshots are labelled; no claim
  about a real model or workspace.
- IX — Pass: reuse existing approval, snapshot and round mechanisms; no new
  general-purpose abstraction or dependency.

Studio owns validation, state, facts and the API.
The Runner and Orchestrator retain their existing responsibilities. No
cross-cutting technology is added.

## Project Structure

### Documentation

`spec.md`, `plan.md`, `research.md`, `data-model.md`, `contracts/studio.md` and
`quickstart.md` and `tasks.md` live in this feature directory.

### Source Code

- `apps/studio/src/domain/flow.ts`: accept skill-free steps and resolve an
  omitted rule to its effective default; accept read-only fields.
- `apps/studio/src/domain/decisions.ts`, `view.ts` and `round.ts`: consistent
  server actions, form approvals and counted finished snapshots.
- `apps/studio/src/domain/run.ts`, app and adapters only if needed; preserve
  the existing concurrency protections.
- `apps/studio/test/domain/`, `test/app/` and `test/integration/`:
  validation, full transition, request snapshots, persistence and
  concurrent/stale actions.
- `specs/007-studio/contracts/`, affected product and architecture pages,
  `docs/status/`, and any other outdated docs: update the established contracts
  and documentation, including guarantees and decisions where applicable.

**Ports**: No new port is planned. If persisted flow representation requires
changes at the existing `StudioStore` port, its PostgreSQL adapter
`apps/studio/src/adapters/postgres-studio-store.ts`, fake
`src/testing/studio-store.fake.ts`, suite `src/testing/studio-store.contract.ts`
and both `test/studio-store.contract.test.ts` and
`test/integration/studio-store.contract.test.ts` change together. Otherwise
verify the existing JSON flow copy round-trips the normalized rule.

## Complexity Tracking

No constitution violation or new cross-cutting dependency identified.
