# Implementation Plan: The Runner on PostgreSQL

**Git Branch**: `005-runner-postgres` | **Feature Directory**: `specs/005-runner-postgres` | **Date**: 2026-12-07 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `specs/005-runner-postgres/spec.md`

**Status**: Waiting for the maintainer's approval

## Summary

The Runner, `apps/runner`, gains a long-lived `serve` command that takes `session.run` work items from PostgreSQL, runs each exactly as `run-step` does, keeps content and run events in PostgreSQL, and finishes each attempt only while it is current. The work queue is a new shared package, `packages/work-queue`, which Studio and the Orchestrator will use to enqueue.

- **Contracts** (`packages/contracts`): every event type declares a list of owners; `session.run` gets two, Studio and the Orchestrator, and its version 1 payload becomes the step request without `runId` and `attempt` (research R2, R3). The step request loses `expectFields`, the result loses `fields` and gains the diagnostic `request-invalid`. Fifteen Runner-owned fact types are added: fourteen run events and `run.attempt-ended` (research R4).
- **Work queue** (`packages/work-queue`): two tables, `work_items` and `work_attempts`; claim with `for update skip locked`, renew and finish on the locked row, each transition a pure decision; a notification on enqueue (research R1, data-model.md).
- **Runner**: the WorkSource port becomes `next`, `renew` and `finish` (research R5); new PostgreSQL adapters for WorkSource, ContentStore and RunEvents; a `serve` use case with a lease keeper that stops a run whose lease it cannot keep (research R6, R7); the container runs as the engineer's user with `HOME` in tmpfs, on the official image by digest, with no Dockerfile (research R8).
- **Providers**: OpenCode Go and OpenRouter by API key files; Claude Code and the `claude-agent` provider leave code and tests (research R9).
- **Follow-ups**: spec 004's T062 (docs only), T064 (image by digest), T066 (60 s), T068 (`run.folder-left`); the five review findings, each with a test that fails first (research R13).
- **Cost of retries** (Q2): only `succeeded` completes an item, so a paid failure, such as a 30-minute timeout, may run up to `attemptLimit` times (3 by default, 90 minutes). The docs state it; the tests bound it with `attemptLimit: 1` where a run does not succeed (research R14).
- **Docs**: written after docs PR 913 merges and this branch is rebased: design pages without status, build status in `docs/architecture/status.md`.

## Technical Context

**Language/Version**: TypeScript and Bun 1.4.5 (see `docs/architecture/decisions.md`)

**Primary Dependencies**:

- `postgres` 4.2.0, exact pin, already the repository's PostgreSQL client (decisions.md, spec 002); declared by `packages/work-queue` and `apps/runner`.
- Workspace packages: `@quatilo/contracts`, `@quatilo/fact-log` (the Runner writes facts with `writeFacts`), `@quatilo/work-queue` (new).
- `zod` 4.6.7, as today.
- External: Docker, OpenCode's official image by digest (`ghcr.io/anomalyco/opencode@sha256:43f16071…`), OpenCode Go and OpenRouter.
- No new library.

**Storage**: PostgreSQL, `quatilo` schema: `facts` (spec 002), `work_items` and `work_attempts` (`packages/work-queue/sql/schema.sql`), `contents` (`apps/runner/sql/schema.sql`), applied in that order by `bun run db:recreate`. Local files remain for `run-step`.

**Testing**:

- Fast tests, with no database, Docker or credentials: the work queue's domain and use cases on its fake; the Runner's domain, `runStep` and `serve` on its fakes with a fake clock.
- Integration tests:
  - `packages/work-queue/test/integration/`: the WorkStore contract suite on PostgreSQL, the concurrency test (SC-002) and the race test (SC-003).
  - `apps/runner/test/integration/`: the ContentStore, WorkSource and RunEvents contract suites on PostgreSQL as well as on the local adapters; `run-as-user.test.ts` (the Linux proof, research R10); `serve.e2e.test.ts`, which starts `src/main.ts serve` as a process and plays the requester with `@quatilo/work-queue` and `@quatilo/fact-log`; `run-step.e2e.test.ts` updated.
- They need the development PostgreSQL, Docker, the image and `RUNNER_TEST_AI_CREDENTIALS` with `opencode-go` and `openrouter`, and fail, never skip, when one is missing.
- Paid requests: about 49 per full check, ceiling 60 (research R14).

**Critical invariants** (spec CI-001 to CI-007). Each proof breaks the behavior in a scratch change, runs the test, records the failure and restores it (task T058):

- CI-001, one holder per item: `packages/work-queue/test/integration/concurrency.test.ts`, 4 claimers and 400 items, checks that no item ever had two attempts with overlapping valid leases. Proof: drop `skip locked` and `for update` from the claim.
- CI-002, only the current attempt: the WorkStore contract suite (late renew and finish refused) and `race.test.ts`, which orders a new claim before a late finish with two connections. Proof: drop the attempt comparison from the finish decision.
- CI-003, each item ends once with its fact: `apps/runner/test/integration/work-source.contract.test.ts` checks one `run.attempt-ended` with `completed` or `given-up` per ended item, and that a rolled-back finish leaves neither. Proof: write the fact in its own transaction.
- CI-004, a lost lease never finishes: `apps/runner/test/app/serve.test.ts`, a refused renewal and a renewal failing past the lease, each expecting the container removed and no `finish`. Proof: let the conclusion call `finish` after `lease-lost`.
- CI-005, content checked on read: the ContentStore contract suite's mismatch case on PostgreSQL and `test/app/prepare.test.ts`. Proof: skip the hash check in the PostgreSQL adapter.
- CI-006, enqueue with the requester's transaction: the WorkStore contract suite (rollback leaves nothing; a refused call stores nothing). Proof: insert outside the given transaction.
- CI-007, only `succeeded` completes: `packages/work-queue/test/domain/finish.test.ts`, every outcome and diagnostic, and the queue end-to-end image-missing run. Proof: complete on any written result.

**Target Platform**: Bun 1.4.5 on an engineer's macOS (Colima) or Linux machine, with Docker and PostgreSQL.

**Project Type**: The Runner component (command line and long-lived process) and one shared library package.

**Performance Goals**: A committed item claimed within one second by an idle Runner (FR-005); 400 items through 4 claimers in the concurrency test within the integration test's default timeout.

**Constraints**:

- The Runner never pulls or builds an image.
- The domain and the use cases never read the clock, timers, the process or the network.
- No retry of a paid test; queue tests that do not succeed use `attemptLimit: 1`, except the free image-missing run.
- Lock order: item row before the fact write lock.

**Scale/Scope**: One new package (about 6 domain and app modules, 1 port), one app changed (3 new adapters, 1 new use case, the WorkSource port reshaped), 15 new fact types, 2 SQL files.

## Constitution Check

Gate: passes before research and after design.

- **I. Platform, Not Methodology**: not applicable; no company process is coded. The queue and the Runner know nothing of flows.
- **II. AI Builds, People Decide**: pass. The Runner records content and facts only; versions stay Studio's, and nothing approves.
- **III. Only Approved Work Runs**: pass. Every attempt, its ending and its result are facts (FR-015, FR-016), so what ran and what it produced can be reconstructed; executing plans is the Orchestrator's, not built here.
- **IV. Deterministic Validation; Unknown Is Not Success**: pass. Only `succeeded` completes an item; a lost lease never finishes; failure paths are tested: lost leases, late results, lost finish responses, an unreachable database, missing keys and the five review findings. Every acceptance criterion has a deterministic test.
- **V. Safe Effects in Production**: not applicable; no production effect.
- **VI. Isolated, Least-Access Agent Sessions**: pass, with the known gap the page states: no network isolation until the Foundation. The container now runs as a non-root user; sessions are tracked from claim to an ended attempt, and a late result is refused, so no result is recorded twice.
- **VII. Open, Vendor-Neutral and API-First**: pass. Providers are reached through OpenCode by API key; the real dependencies and costs are stated: OpenCode Go's subscription, OpenRouter's per-request billing, and the retry cost of Q2.
- **VIII. Evidence Over Claims**: pass. The Linux proof is recorded as what it is, a container with the Runner's options, not a paid session on Linux; the key proof is a real call with and without the key.
- **IX. Simplicity and Small Steps**: pass. The new package is required by Q4 and the code structure; no other abstraction is added. Ports, adapters and fakes are recorded decisions.

Owning component: the Runner owns every behavior except enqueueing, which belongs to the requesters through `packages/work-queue`, a package of no component (FR-014). Studio and the Orchestrator are not built.

One rule is bent, and listed for the maintainer: `session.run` version 1 changes in place instead of becoming version 2 (research R2).

## Project Structure

### Documentation (this feature)

```text
specs/005-runner-postgres/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── cli.md
│   └── work-queue.md
├── checklists/requirements.md
├── linux-proof.md        # written by the Linux proof task
└── tasks.md
```

### Source Code (repository root)

```text
packages/
├── contracts/
│   ├── src/domain/
│   │   ├── envelope.ts, define.ts, registry.ts   # owners: a list; producer one of them
│   │   ├── production.ts                          # registers the new types
│   │   ├── types/session-run.ts                   # two owners, the step request payload
│   │   ├── types/run-events.ts                    # new: 14 run event facts and run.attempt-ended
│   │   └── runner/step-request.ts, step-result.ts # no expectFields, no fields, request-invalid
│   ├── src/index.ts                               # EventTypeInfo.owners; new exports
│   └── schemas/                                   # regenerated: session.run.v1.json and 15 new files
├── fact-log/                                      # unchanged
└── work-queue/                                    # new
    ├── package.json, tsconfig.json, AGENTS.md
    ├── sql/schema.sql
    ├── src/
    │   ├── domain/items.ts       # enqueue validation: contract, kind work, owner, ids
    │   ├── domain/lease.ts       # claim, expiry, renew and finish decisions
    │   ├── domain/errors.ts      # WorkRefused and its guard
    │   ├── app/enqueue.ts, claim.ts, renew.ts, finish.ts
    │   ├── adapters/postgres-work-store.ts
    │   ├── testing/work-store.fake.ts, work-store.contract.ts, index.ts
    │   ├── ports.ts              # WorkStore<Tx>
    │   └── index.ts
    └── test/
        ├── domain/*.test.ts, app/*.test.ts, work-store.contract.test.ts
        └── integration/work-store.contract.test.ts, concurrency.test.ts, race.test.ts

apps/runner/
├── package.json                  # deps: work-queue, fact-log, postgres; runner:image pulls; runner:poc removed
├── sql/schema.sql                # new: quatilo.contents
├── image/                        # deleted
├── src/
│   ├── domain/config.ts          # image by digest, new fields, unreachable grace 60
│   ├── domain/container-spec.ts  # user, HOME, tmpfs /tmp only, no comma checks
│   ├── domain/request.ts         # the step request from a claim's raw JSON
│   ├── domain/events.ts          # run.refused, run.folder-left, stopping reason lease-lost
│   ├── domain/facts.ts           # new: run event → fact, run.attempt-ended
│   ├── domain/lease.ts           # new: is the lease still safe
│   ├── domain/command.ts         # serve arguments
│   ├── domain/output.ts, result.ts, outcome.ts, names.ts, cancellation.ts, observed.ts  # fields and dead code removed
│   ├── app/run-step.ts           # claim and finish; defect → runner-failed; folder-left; lease-lost skips finish
│   ├── app/serve.ts              # new: claim loop, lease keeper, request-invalid, shutdown
│   ├── adapters/postgres-work-source.ts, postgres-content-store.ts, postgres-run-events.ts  # new
│   ├── adapters/local-work-source.ts   # next, renew, finish
│   ├── adapters/docker-containers.ts   # --user
│   ├── adapters/opencode-session.ts    # claude-agent code removed
│   ├── testing/work-source.fake.ts, work-source.contract.ts  # reshaped
│   ├── testing/content-store.contract.ts                     # mismatch case
│   ├── ports.ts                  # WorkSource reshaped
│   └── main.ts                   # serve, top-level catch → 3, --workspace comma → 2, uid and gid
└── test/
    ├── domain/*, app/serve.test.ts, app/*.test.ts (updated)
    ├── fixtures/workspace/       # opencode-go key, child A on OpenCode Go
    └── integration/
        ├── content-store.contract.test.ts, work-source.contract.test.ts, run-events.contract.test.ts  # + PostgreSQL
        ├── run-as-user.test.ts   # new: the Linux proof
        ├── serve.e2e.test.ts     # new
        ├── run-step.e2e.test.ts  # subagent run moved; usage assertion; claude-agent removed
        ├── opencode-container.ts, agent-session.contract.test.ts         # OpenCode Go in place of claude-agent
        └── poc.proof.ts          # deleted

scripts/db-recreate.ts            # schemaFiles: + work-queue, + runner
```

**Ports**:

- `WorkSource` (apps/runner, changed): `next`, `renew`, `finish`. Adapters `local-work-source.ts` and `postgres-work-source.ts`; fake `testing/work-source.fake.ts`; suite `testing/work-source.contract.ts`, run by `test/work-source.contract.test.ts` on the fake and by `test/integration/work-source.contract.test.ts` on both adapters.
- `ContentStore` (apps/runner, new adapter): `postgres-content-store.ts` next to `folder-content-store.ts`; the existing fake and suite, with the mismatch case; both adapters in `test/integration/content-store.contract.test.ts`.
- `RunEvents` (apps/runner, new adapter): `postgres-run-events.ts` next to `stdout-run-events.ts`; the existing fake and suite; both adapters in `test/integration/run-events.contract.test.ts`.
- `WorkStore<Tx>` (packages/work-queue, new): `postgres-work-store.ts`; fake and suite in `src/testing/`; `test/work-store.contract.test.ts` and `test/integration/work-store.contract.test.ts`.
- `Containers`, `AgentSession`, `RunFolders`, `Clock`, `Ids`: unchanged types; the Docker adapter adds `--user`, the OpenCode adapter loses `claude-agent`.

**Structure Decision**: The layout of `docs/architecture/code.md` for both modules. `packages/work-queue` has no `main.ts`; the Runner composes `postgresWorkStore(sql)`, `postgresFactStore(sql)` and its adapters in `src/main.ts`, sharing one postgres.js pool, so the queue's and the facts' changes share one transaction.

## Decisions beyond the answers

Listed for the maintainer's approval of this plan:

1. `session.run` version 1 changes in place rather than becoming version 2 (research R2).
2. Every event type declares `owners` as a list, `plan.approved` included (research R2).
3. The required fact of an attempt is a new type, `run.attempt-ended`; `run.finished` stays a best-effort run event (research R4).
4. The WorkSource port becomes `next`, `renew`, `finish`, with the local adapter answering trivially (research R5).
5. A run is stopped when the lease is within `renewSeconds` of its end without a successful renewal (research R6).
6. The serve process limits its runs in the process; folder places stay as they are (research R7).
7. The OpenCode Go test model is `opencode-go/glm-5.3-flash`, after `hy4-flash` did not start subagents in parallel (research R9).
8. The Linux proof runs without model calls, needs Bun installed for the maintainer's user on the Linux server, with a fallback that installs nothing (research R10).
9. `poc.proof.ts` and `runner:poc` are deleted (research R13).
10. The run-step subagent run moves into the queue end-to-end test to stay under the ceiling (research R14).

## Complexity Tracking

| Violation | Why Needed | Simpler Alternative Rejected Because |
| --------- | ---------- | ------------------------------------ |
| `session.run` v1 payload changed in place (communication.md, "Versions") | No converter from the old payload can exist, and nothing produced it | A version 2 with a converter that cannot convert breaks the registry's promise; pre-release data is disposable (decisions.md). Ends at the first release, after which every change is versioned |
