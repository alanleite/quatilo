# Implementation Plan: The Studio, first delivery

**Git Branch**: `007-studio` | **Feature Directory**: `specs/007-studio` | **Date**: 2026-12-08 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `specs/007-studio/spec.md`

**Status**: Implemented; the maintainer reviews the plan in the pull request

## Summary

Studio, `apps/studio`, becomes a process with an HTTP API and a fact reader. Its decisions are pure functions over one aggregate, the artifact with its flow runs, that return the changes to store, the facts to write and the work to enqueue; the use cases load the aggregate under a row lock, call the domain and apply the result in one transaction (research R1). The `quatilo` CLI, a new app `apps/cli`, starts PostgreSQL, Studio and one Runner as processes and creates accounts through Studio's own command (research R11).

- **Studio domain**: the catalog, flow, teams and options schemas; the checks of a round's `fields.json`; the rule; the step's state machine and every decision of the API; the round's request; the step's read model; the HTTP routes and bodies.
- **Studio ports**: the nine of the page, StudioStore, WorkRequests, Facts, ContentStore, Workspace, Authentication, Roles, Clock and Ids, each with a real adapter, a fake and one contract suite (research R13).
- **Contracts**: seven Studio fact types; `version.approved` replaces `plan.approved`; `session.run` and the step request name their input versions `versions` (research R5).
- **Work queue**: a work item may carry its own attempt limit, set at enqueue (research R9).
- **Content store**: its SQL and PostgreSQL adapter move from `apps/runner` to a new package, `packages/content-store`, which the Runner writes and Studio reads (research R8).
- **Database**: three users, the schema's owner, `quatilo_studio` and `quatilo_components`; row-level security on `quatilo.facts`; grants per table in each package's SQL; `bun run db:recreate` creates the users (research R7).
- **Runner**: only the `artifacts` → `versions` rename, `/run/versions/`, and the content store's adapter from the new package.
- **Example workspace**: `examples/workspace/` with the team, the catalog, `idea` and `change`, their skills and Studio's options (research R12).
- **Proof**: an end-to-end test of the `idea` flow through `quatilo up`, `quatilo user add`, the API, the queue and the Runner on a paid model (research R12).

## Technical Context

**Language/Version**: TypeScript and Bun 1.4.5 (see `docs/architecture/decisions.md`)

**Primary Dependencies**:

- `postgres` 4.2.0 and `zod` 4.6.7, as today.
- `js-yaml` 5.5.0, already a root development dependency, becomes a dependency of `apps/studio` to read the workspace's YAML (research R3).
- Bun's HTTP server and `Bun.password` (argon2id) in adapters and the composition point only (research R2, R4).
- Workspace packages: `@quatilo/contracts`, `@quatilo/fact-log`, `@quatilo/work-queue`, `@quatilo/content-store` (new).
- External: Docker and the `postgres:17.6` image for `quatilo up`; the Runner's prerequisites for the end-to-end test.

**Storage**: PostgreSQL, `quatilo` schema. New: `quatilo.contents` moves to `packages/content-store/sql/schema.sql`; Studio's tables in `apps/studio/sql/schema.sql` (data-model.md). Order in `scripts/db-recreate.ts`: fact log, work queue, content store, Studio.

**Testing**:

- Fast tests: Studio's domain with values; every use case with the fakes, sharing one in-memory database and transaction (research R13), driven through `handleRequest` as a client would (`test/app/idea-flow.test.ts`, `steps.test.ts`, `rounds.test.ts`); the CLI's argument checks and its `up` use case with fakes.
- Integration tests: each Studio port's contract suite on its adapter, as Studio's database user; the content store's suite on PostgreSQL; the work queue's suite with a per-item limit; `apps/studio/test/integration/database-users.test.ts` (User Story 7); `apps/studio/test/integration/rounds.test.ts`, where the test plays the Runner on the real queue with no model (User Story 4); `apps/studio/test/integration/studio.e2e.test.ts`, the `idea` flow through `quatilo up` and the real Runner (User Story 1).
- Paid requests: the end-to-end test makes about 10; the paid request ledger moves from `apps/runner/test/integration/` to `scripts/paid-requests.ts` so one ceiling covers both suites (research R12).

**Critical invariants** (spec CI-001 to CI-006). Each proof breaks the behavior in a scratch change, runs the test, records the failure and restores it (task T080):

- CI-001, approvals only by Studio and only from people: `database-users.test.ts`. Proof: drop the components' insert policy's `type <> 'version.approved'` condition, and separately the check constraint.
- CI-002, a finished step never changes: `test/app/steps.test.ts`, every write on a finished step. Proof: drop the finished check in `writable` (`src/domain/decisions.ts`).
- CI-003, the rule: `test/domain/rule.test.ts` and `test/app/steps.test.ts`. Proof: count reactions without role filtering, and accept a stale version.
- CI-004, one version per valid current result: `test/domain/decisions.test.ts` (a round no longer current), `test/app/rounds.test.ts` (same fact twice) and `test/integration/rounds.test.ts`. Proof: skip the current-round check; with the handled-item check removed too for the fact read twice.
- CI-005, own inputs only: `test/app/steps.test.ts`. Proof: return every person's inputs of the open version.
- CI-006, three attempts per round: `test/app/rounds.test.ts` and `test/integration/rounds.test.ts`. Proof: enqueue the retry with the full limit.

**Target Platform**: Bun 1.4.5 on an engineer's macOS (Colima) or Linux machine, with Docker.

**Project Type**: The Studio component (HTTP API and fact reader), the `quatilo` CLI, and changes to three packages and the Runner.

**Performance Goals**: Pilot scale, a handful of people and flow runs; a signal reaches a following client within two seconds of a change.

**Constraints**:

- Studio never calls the Runner; rounds go through the work queue and come back as facts.
- The domain and the use cases never read the clock, timers, randomness, the process or the network.
- Studio's API binds `127.0.0.1` only.
- No content hash leaves the API.
- Lock order in one transaction: the artifact or flow run row, then the work item, then the fact write lock.

**Scale/Scope**: One new app with about 15 domain modules, 15 use cases and 9 ports; one new small app (the CLI, 4 ports); one new package; 7 new fact types; 2 new SQL files.

## Constitution Check

Gate: passes before research and after design.

- **I. Platform, Not Methodology**: pass. Studio knows no component, step or flow by name: the catalog, flows, rules and skills are workspace files. The example flows are files in `examples/workspace/`, and the tests also run flows they write themselves.
- **II. AI Builds, People Decide**: pass. Versions come only from rounds or the flow's declared fields; every step finishes with a person's approval counted by the server (FR-014, FR-015); approvals are facts with a person as actor, tied to the exact version; a finished step never changes (CI-002).
- **III. Only Approved Work Runs**: pass for what is built. Every reaction, version, round failure and finish is a fact; the Orchestrator's check at dispatch is not built here.
- **IV. Deterministic Validation; Unknown Is Not Success**: pass. A result is recorded only when it passes deterministic checks; an unknown or failed outcome never records a version; failure paths are tested: stale versions, late results, a given-up item, invalid results, a missing hash, the same fact twice.
- **V. Safe Effects in Production**: not applicable.
- **VI. Isolated, Least-Access Agent Sessions**: pass. Studio adds nothing to the session's access; the Runner's known gaps stay listed in Build status.
- **VII. Open, Vendor-Neutral and API-First**: pass. Everything a person does goes through the API; the model is workspace configuration; the paid providers and their cost in the test are stated.
- **VIII. Evidence Over Claims**: pass. The end-to-end test is labeled as what it proves: one run of the `idea` flow on one model, structure only.
- **IX. Simplicity and Small Steps**: pass, with the justifications in Complexity Tracking. The API ships the page's operations and no more; no web app, no plugin loader.

## Project Structure

### Documentation (this feature)

```text
specs/007-studio/
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── api.md          # the Studio API's bodies
│   ├── cli.md          # quatilo up, quatilo user add, and Studio's own commands
│   ├── round.md        # what a round sends and gets back
│   └── workspace.md    # catalog, flows, teams and studio.yaml as Studio reads them
├── checklists/requirements.md
└── tasks.md
```

### Source Code (repository root)

```text
apps/
├── studio/
│   ├── sql/schema.sql
│   ├── src/
│   │   ├── domain/
│   │   │   ├── catalog.ts        # catalog schema, prop and value types, emptiness
│   │   │   ├── flow.ts           # flow schema and its checks against the catalog
│   │   │   ├── workspace.ts      # teams and studio.yaml schemas
│   │   │   ├── fields.ts         # the field structure and the checks of fields.json
│   │   │   ├── rule.ts           # counting reactions against the rule
│   │   │   ├── run.ts            # the flow run aggregate, its changes and effects
│   │   │   ├── decisions.ts      # start, save input, comment, react, retry, record a round's end
│   │   │   ├── round.ts          # the session.run payload and the round's input
│   │   │   ├── view.ts           # what a person reads of a step, and the actions
│   │   │   ├── facts.ts          # Studio's facts as written events
│   │   │   ├── api.ts            # routes, bodies and error answers
│   │   │   ├── command.ts        # Studio's command-line arguments
│   │   │   └── errors.ts         # refusals as values
│   │   ├── app/                  # one use case per operation, handle-request, handle-fact
│   │   ├── adapters/             # postgres-studio-store, queue-work-requests, log-facts,
│   │   │                         # postgres-content (from @quatilo/content-store), folder-workspace,
│   │   │                         # local-accounts, teams-roles, system-clock, uuid-ids
│   │   ├── testing/              # fakes and contract suites of the nine ports
│   │   ├── ports.ts
│   │   └── main.ts               # `serve` (HTTP server, fact reader) and `user-add`
│   └── test/ and test/integration/
└── cli/
    ├── src/
    │   ├── domain/               # arguments, the data folder's state, the Runner's configuration
    │   ├── app/                  # up, user-add
    │   ├── adapters/             # docker, processes, state-files, randomness
    │   ├── testing/
    │   ├── ports.ts
    │   └── main.ts
    └── test/

packages/
├── contracts/                    # Studio's facts, version.approved, versions
├── fact-log/                     # check constraint renamed; row-level security; grants
├── work-queue/                   # attempt_limit per item; grants
└── content-store/                # new: sql/schema.sql, port, adapter, fake, contract suite

apps/runner/                      # versions rename; content store from the package; grants
examples/workspace/               # team, catalog, flows, skills, studio.yaml, .opencode/
scripts/db-recreate.ts            # roles, owner, schema checksum, --if-changed
scripts/paid-requests.ts          # the shared paid request ledger (moved)
```

**Ports** (Studio, each with `src/testing/<port>.fake.ts`, `<port>.contract.ts`, `test/<port>.contract.test.ts` and `test/integration/<port>.contract.test.ts`):

- StudioStore: `postgres-studio-store.ts`.
- WorkRequests: `queue-work-requests.ts`, over `@quatilo/work-queue`.
- Facts: `log-facts.ts`, over `@quatilo/fact-log`.
- ContentStore: `postgres-content.ts`, over `@quatilo/content-store`.
- Workspace: `folder-workspace.ts`.
- Authentication: `local-accounts.ts`.
- Roles: `teams-roles.ts`.
- Clock: `system-clock.ts`.
- Ids: `uuid-ids.ts`.

The CLI's ports: Docker (`docker.ts`), Processes (`processes.ts`), StateFiles (`state-files.ts`) and Randomness (`randomness.ts`). `packages/content-store`: one port, ContentStore, with its PostgreSQL adapter.

**Structure Decision**: Studio follows `docs/architecture/code.md` like the Runner. The HTTP server and the fact reader's loop live in `src/main.ts`, the edge where requests arrive; everything they call is a use case. The CLI is an app, since it is the product's command line (`@quatilo/cli` in decisions.md), and starts Studio and the Runner as processes, so it imports neither.

## Complexity Tracking

| Addition | Why Needed | Simpler Alternative Rejected Because |
| -------- | ---------- | ------------------------------------ |
| `packages/content-store` | Studio reads what the Runner writes; spec 005 kept the content store in the Runner "until Studio needs to read content" | Studio reading the Runner's table from its own SQL would make two modules own one table |
| `apps/cli` with four ports | `quatilo up` and `quatilo user add` are in scope; decisions.md names the CLI as the product's | A repository script is tooling, not the product, and would not follow the code rules |
| An attempt limit per work item | The page's self-healing rounds need it, and communication.md already designs it | Giving up at the taker's limit would let a round run up to nine attempts |
