# Implementation Plan: Resolve a stopped execution

**Branch**: `061-close-pilot` | **Spec**: [spec.md](spec.md)

## Summary

Studio reads the authoritative fact log under the artifact lock, checks the caller's
current workspace restart roles, and records a single resolution fact with a
note. The Orchestrator consumes the fact, locks the matching stopped run,
rechecks identity and roles against the current workspace and marks it cancelled
without rerunning the merge. It records a separate release acknowledgement in
the same transaction as that transition and reader position. Studio's projected
history retains both facts; restart and archive remain refused until the
matching acknowledgement exists, including after a crash or delayed projection.
If the request is no longer valid at consumption, the Orchestrator records a
rejection, preserving the stop and permitting another request after rejection.

Studio exposes the stop reason on the artifact and filters `/v1` candidates
before pagination. The web app displays the status and resolution control and
offers the pending filter on Home.

`POST /artifacts/{artifact}/execution-runs/{run}/resolve` accepts `{"note":
"..."}` and derives the person and roles from authentication and workspace.
It returns 202 once the request fact is committed, not when release finishes;
invalid notes, unauthorized users, unknown or non-stopped runs and requests
already awaiting acknowledgement receive a distinct refusal envelope and no
new fact; the web app explains that processing remains pending.

## Technical Context

TypeScript, Bun, PostgreSQL, React and existing fact contracts. No new
dependency. The API, facts, stores, projection and UI each have deterministic
tests; integration uses a disposable database and the test lock.

CI-001 is verified by role, stale and concurrent resolution tests: remove the
role or duplicate check and the corresponding test must fail.

## Constitution Check

I pass: no fixed company flow. II and III pass: only a person resolves and
approvals remain unchanged. IV pass: unknown is never retried, failure paths are
tested. V not applicable: no production effect. VI unchanged. VII pass: API
and reference client. VIII pass: synthetic integration is labeled. IX pass:
existing ports and transactions are reused. No new technology.

## Project Structure

- `packages/contracts`: person-authored resolution fact and generated schema.
- `apps/studio/src/domain`: resolution decision, event projection, list filter.
- `apps/studio/src/app`: authenticated API, locked resolution and list use case.
- `apps/studio/src/adapters`: PostgreSQL queries and fact-log adapter;
  `src/testing` fakes and shared contract tests match them.
- `apps/orchestrator/src/domain` and `src/app`: consume the resolution, change
  the matched stopped run; `src/adapters` and `src/testing` preserve the store.
- `apps/studio-web`: StudioApi port, HTTP and fake adapters, domain and page.
- Architecture and Build status document the decision and delivered behavior.

Existing ports are extended only where necessary. Facts uses `log-facts.ts`,
`facts.fake.ts`, `facts.contract.ts` and its fast/integration test files;
StudioStore uses `postgres-studio-store.ts`, `studio-store.fake.ts`,
`studio-store.contract.ts` and both contract tests; StudioApi uses
`http-studio-api.ts`, `studio-api.fake.ts`, `studio-api.contract.ts` and both
contract tests. OrchestratorStore remains unchanged.

## Complexity Tracking

None.
