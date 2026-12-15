# Implementation Plan: Runner identity and cleanup at start

**Git Branch**: `006-runner-identity` | **Feature Directory**: `specs/006-runner-identity` | **Date**: 2026-12-07 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `specs/006-runner-identity/spec.md`

**Status**: The maintainer's answers of 2026-12-07 are the decisions; this plan is reviewed with the pull request

## Summary

Every Runner process gets an identity, a name people read and a new instance per start. The work queue records who claimed each attempt, every Runner fact names its Runner as actor, and the fact that ends an attempt names the Runner that held it. `runner serve` refuses to start next to another `serve` of the same name on the machine, and before anything else removes the containers and run folders an earlier `serve` of its name left behind, never another Runner's, a `run-step`'s or an old one's.

- **Identity** (research R1): `name` in the configuration or the hostname's first label; a UUID instance.
- **Name lock** (R2): a new port, `NameLocks`, holding a lock file in the temporary folder for the life of `serve`.
- **Queue** (R3): `work_attempts.claimed_by`, an opaque string the claimer gives.
- **Facts** (R4): actor `runner/<name>`; optional `holder` in `run.attempt-ended` and its `attempts`.
- **Cleanup** (R5, R6): labels and a `runner.json` marker say which `serve` started what; `cleanUp` removes only what `serve` of this name started.
- **Tests** (R8, R9): unique test names; the two proofs the lead asked for.
- **Docs**: the page, communication.md, overview.md, Build status, `AGENTS.md` files.

## Technical Context

**Language/Version**: TypeScript and Bun 1.4.5 (see `docs/architecture/decisions.md`)

**Primary Dependencies**: none new. `bun:sqlite` for the name lock, as the places already use; `node:os` for the hostname and the temporary folder, in `main.ts` and the adapter only.

**Storage**: PostgreSQL, one column added to `quatilo.work_attempts`; a `runner.json` file per run folder; one lock file per Runner name in the temporary folder.

**Testing**: Bun fast tests for the domain and the use cases, with the in-memory fakes; integration tests only for adapters, each port's contract suite against real infrastructure (see `docs/architecture/code.md`); deterministic scripts, and `bun run check`. No new paid request: the new end-to-end cases stop before any instructions are sent.

**Critical invariants** (spec CI-001 to CI-003). Each proof breaks the behavior in a scratch change, runs the test, records the failure and restores it:

- CI-001, cleanup's scope: `apps/runner/test/integration/clean-up.test.ts` and `apps/runner/test/app/clean-up.test.ts`. Proof: drop the command label from `leftoverLabels`, and the `run-step` container is removed; drop the marker check, and the other name's folder is removed.
- CI-002, the claimer stored with the claim and kept: the WorkStore contract suite, on the fake and on PostgreSQL. Proof: let `decideClaim` write the claimer on the expired attempt's row too, and the earlier holder is lost.
- CI-003, the holder of an ended attempt: `two-runners.test.ts` and `apps/runner/test/domain/facts.test.ts`. Proof: use the recorder's identity as the holder of a lease-expired attempt.

**Target Platform**: Bun 1.4.5 on macOS (Colima) or Linux, with Docker and PostgreSQL.

**Project Type**: The Runner component and the shared work queue package.

**Performance Goals**: Cleanup lists containers once by label and folders once per start; no change to claims.

**Constraints**: The queue stays free of the Runner's meaning; the step result's contract does not change (Q4); the facts' version stays 1: `holder` is optional, and the envelope's `actor.id` is any non-empty string (`packages/contracts/src/domain/envelope.ts`), so `runner/<name>` needs no schema change. The staging database needs the `alter table` of data-model.md before a Runner of this change starts on it.

**Scale/Scope**: A handful of Runners per queue; tens of containers per machine at most.

## Constitution Check

Gate passed before research and again after design.

- **I. Platform, Not Methodology**: Not applicable; no company process involved.
- **II. AI Builds, People Decide**: Not applicable; nothing approves or versions artifacts.
- **III. Only Approved Work Runs**: Pass. "Every decision and every action MUST leave a record": each attempt now records which Runner ran it, which strengthens the record.
- **IV. Deterministic Validation**: Pass. Every scenario has a deterministic test; failure paths covered: a taken name, a lock that cannot be taken, a container that cannot be removed or proven gone, a folder that cannot be deleted, an unparseable claimer, a lease-expired attempt recorded by another Runner.
- **V. Safe Effects in Production**: Not applicable.
- **VI. Isolated, Least-Access Agent Sessions**: Pass. Leftover containers, which keep CPU, memory and mounted credentials, are removed at start; the marker file is outside every mount, so sessions gain no access.
- **VII. Open, Vendor-Neutral and API-First**: Pass; no new dependency.
- **VIII. Evidence Over Claims**: Pass. The pull request carries the full check's summary and the critical-invariant proofs; the macOS temporary-folder limit of the name lock (R2) is stated.
- **IX. Simplicity and Small Steps**: Pass. One new port (`NameLocks`) with its fake and contract suite, which code.md requires and the constitution exempts; no registry of Runners, no new fact type.

Owning components: every behavior is the Runner's; recording the claimer is the shared queue's, on the Runner's call.

## Project Structure

### Documentation (this feature)

```text
specs/006-runner-identity/
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/cli.md
├── checklists/requirements.md
└── tasks.md
```

### Source Code (repository root)

```text
packages/work-queue/
├── sql/schema.sql                         # claimed_by
├── src/domain/lease.ts                    # claimer in decideClaim; claimedBy in rows, ExpiredAttempt, AttemptEnd
├── src/app/claim.ts                       # claimer option, refused when empty
├── src/adapters/postgres-work-store.ts    # reads and writes claimed_by
├── src/testing/work-store.fake.ts         # keeps claimedBy
├── src/testing/work-store.contract.ts     # claimer stored and kept through every ending
├── src/testing/fixtures.ts                # a default claimer for tests
└── test/                                  # domain and use case tests

packages/contracts/
├── src/domain/types/run-events.ts         # optional holder in run.attempt-ended and its attempts
└── schemas/                               # regenerated

apps/runner/
├── src/domain/identity.ts                 # new: name rule and default, claimer format, holderOf, actorOf, leftoverLabels, owner
├── src/domain/config.ts                   # optional name
├── src/domain/container-spec.ts           # labels from the owner
├── src/domain/facts.ts                    # actor from the recorder; holder and attempts' holders
├── src/app/clean-up.ts                    # new use case
├── src/app/run-step.ts                    # owner in RunInput, passed to containerSpec
├── src/app/serve.ts                       # identity in ServeInput
├── src/ports.ts                           # Containers.listLabelled; RunFolders.leftovers, removeLeftover; NameLocks
├── src/adapters/docker-containers.ts      # listLabelled
├── src/adapters/disk-run-folders.ts       # owner; runner.json; leftovers; removeLeftover
├── src/adapters/file-name-locks.ts        # new: NameLocks on a SQLite lock file
├── src/adapters/postgres-work-source.ts   # claimer; holders in facts
├── src/adapters/postgres-run-events.ts    # actor from the identity
├── src/testing/                           # fakes and contract suites of the changed ports; name-locks.fake.ts and .contract.ts
├── src/main.ts                            # hostname, identity, name lock, cleanUp before the database
└── test/
    ├── domain/identity.test.ts
    ├── app/clean-up.test.ts
    ├── name-locks.contract.test.ts
    └── integration/
        ├── name-locks.contract.test.ts
        ├── clean-up.test.ts
        ├── two-runners.test.ts
        └── serve.e2e.test.ts              # SIGKILL restart; same-name refusal

docs/architecture/runner.md, communication.md, overview.md; docs/status/build.md
apps/runner/AGENTS.md, packages/work-queue/AGENTS.md
```

**Ports**:

- `NameLocks` (new): `src/ports.ts`; adapter `src/adapters/file-name-locks.ts`, given its folder (`/tmp` in `main.ts`); `src/testing/name-locks.fake.ts` and `name-locks.contract.ts`; `test/name-locks.contract.test.ts` and `test/integration/name-locks.contract.test.ts`. The integration suite also kills a holder process and takes the lock after, and refuses a lock file that is a link.
- `Containers` (changed: `listLabelled`): suite and fake extended; the integration suite starts labelled containers.
- `RunFolders` (changed: owner, `leftovers`, `removeLeftover`): suite and fake extended, with two owners on one runs folder.
- `WorkStore` of the queue (changed rows): suite extended.

**Structure Decision**: The existing layout of `apps/runner` and `packages/work-queue`; one new domain file, one use case, one port.

## Complexity Tracking

No violation.
