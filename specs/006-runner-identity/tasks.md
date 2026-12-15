# Tasks: Runner identity and cleanup at start

**Input**: Design documents from `specs/006-runner-identity/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/cli.md, quickstart.md

**Tests**: Required (constitution IV): each behavior gets a test that fails without it; critical invariants get a recorded proof (T030).

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: US1 (attempts name their Runner), US2 (cleanup at start), US3 (labels)

## Phase 1: Setup

- [x] T001 Rebase on `origin/main` with `bun run feature:sync` if PR #32 merged; otherwise continue and sync before the pull request (T034)

## Phase 2: Foundational (blocks every story)

- [x] T002 [P] Write `apps/runner/src/domain/identity.ts`: `RunnerIdentity`, `RunnerOwner` with `command`, the name rule, `runnerName(configured, hostname)` returning a name or problems, where only an absent name falls back to the hostname, `claimerOf`, `holderOf` (null on anything that does not parse), `actorOf`, `ownerLabels`, `leftoverLabels(name)`; tests in `apps/runner/test/domain/identity.test.ts` (a hostname's first label, lowercased; uppercase, underscore, 64 characters, empty and dot-only hostnames refused)
- [x] T003 [P] Add the optional `name` to `apps/runner/src/domain/config.ts`, refused when it breaks the rule, `""` included; tests in `apps/runner/test/domain/config.test.ts`
- [x] T004 Add `claimed_by text check (claimed_by <> '')` to `packages/work-queue/sql/schema.sql` (data-model.md, Work queue); the staging `alter table` goes in the pull request (T034)

## Phase 3: User Story 1 - Every attempt names the Runner that took it (P1)

**Goal**: The queue stores the claimer; every Runner fact names its Runner; `run.attempt-ended` names the holder of the ended attempt and of every attempt in its list.

**Independent Test**: `two-runners.test.ts` (T012).

- [x] T005 [US1] In `packages/work-queue/src/domain/lease.ts`: `AttemptRow.claimedBy`, `decideClaim` option `claimer` set on the new attempt only, `ExpiredAttempt.claimedBy`, `AttemptEnd.claimedBy` from `endingsOf`; tests in `packages/work-queue/test/domain/lease.test.ts`
- [x] T006 [US1] In `packages/work-queue/src/app/claim.ts`, take `claimer` and refuse an empty one as a defect; update `packages/work-queue/test/app/queue.test.ts` and `src/testing/fixtures.ts`
- [x] T007 [US1] Store and read `claimed_by` in `packages/work-queue/src/adapters/postgres-work-store.ts` and keep `claimedBy` in `src/testing/work-store.fake.ts`
- [x] T008 [US1] Extend `packages/work-queue/src/testing/work-store.contract.ts`: the claimer is stored with the claim, kept when the attempt finishes or its lease runs out, returned in expired attempts and in the endings of an item that ends (CI-002)
- [x] T009 [P] [US1] Add optional `holder: { name, instance }` to `run.attempt-ended` and to each entry of its `attempts` in `packages/contracts/src/domain/types/run-events.ts`; run `bun run contracts:export`; contract tests for both shapes; update every existing test and example that expects the actor id `runner`
- [x] T010 [US1] In `apps/runner/src/domain/facts.ts`, take the recorder's name for the actor and the holder for `run.attempt-ended` and its attempts; tests in `apps/runner/test/domain/facts.test.ts`, including a lease-expired attempt recorded by another Runner (CI-003)
- [x] T011 [US1] Pass the identity through `apps/runner/src/adapters/postgres-work-source.ts` (claimer on claim; holders from the queue's `claimedBy`, the own identity for a finish) and `apps/runner/src/adapters/postgres-run-events.ts` (actor); update `src/testing/work-source.fake.ts` and the suites
- [x] T012 [US1] Write `apps/runner/test/integration/two-runners.test.ts`: two PostgreSQL work sources with different Runner names on one queue, with a success, failures, a lease that runs out and is ended by the other, and a given-up item; every attempt's `claimed_by`, every fact's actor and every holder match the source that claimed (SC-002, CI-003)
- [x] T012a [US1] In `apps/runner/test/integration/serve.e2e.test.ts`: two `serve` processes with different names on one queue and 20 items whose skill is missing, so no container or model call; every attempt's `claimed_by` names one of the two processes by the name and instance each reported at start, and every Runner fact of the attempt has that process's actor (SC-001)

## Phase 4: User Story 2 - A restarted Runner removes what its earlier process left (P1)

**Goal**: One `serve` per name per machine; leftovers of earlier `serve` processes of that name removed before anything else.

**Independent Test**: `clean-up.test.ts` (T019) and the serve end-to-end cases (T022).

- [x] T013 [US2] Add `NameLocks` to `apps/runner/src/ports.ts`; `src/testing/name-locks.fake.ts`, `src/testing/name-locks.contract.ts`, `test/name-locks.contract.test.ts`
- [x] T014 [US2] Write `apps/runner/src/adapters/file-name-locks.ts` on an exclusive SQLite transaction in a given folder, `failed` for a lock file that is a link or not the user's; `test/integration/name-locks.contract.test.ts`, which also kills a holder process and then takes the lock, and refuses a link
- [x] T015 [US2] Add `Containers.listLabelled(labels)` to `src/ports.ts`, `src/adapters/docker-containers.ts`, `src/testing/containers.fake.ts` and `src/testing/containers.contract.ts`
- [x] T016 [US2] Give `createDiskRunFolders` the owner and write `runner.json` in each folder it creates; add `RunFolders.leftovers()` and `removeLeftover(name)` to `src/ports.ts`, `src/adapters/disk-run-folders.ts`, `src/testing/run-folders.fake.ts` and `src/testing/run-folders.contract.ts`, with two owners on one runs folder
- [x] T017 [US2] Write the use case `apps/runner/src/app/clean-up.ts`: list leftover containers by `leftoverLabels`, remove each, prove each gone by name, list and remove leftover folders, report each removal and failure; never throw on a failure
- [x] T018 [US2] Tests in `apps/runner/test/app/clean-up.test.ts` with fakes: only `serve` leftovers of this name go; a removal or proof that fails is reported and the rest goes on; a container listing that fails is reported and folders are still cleaned, and a folder listing that fails is reported; a folder without `runner.json` stays; the use case never throws (CI-001)
- [x] T019 [US2] Write `apps/runner/test/integration/clean-up.test.ts` with the real Docker and disk adapters: containers labelled as `serve` of the test's name, `serve` of another name, `run-step` of the test's name and `quatilo.runner=1`, and folders with each marker; only the first container and its folder go (SC-003, CI-001)
- [x] T020 [US2] In `apps/runner/src/main.ts`: resolve the name from the configuration or `os.hostname()`, create the instance, hold the name lock in `/tmp` before waiting for PostgreSQL (exit 2 when taken or failed), report the name and instance on standard error, run `cleanUp`, pass the identity to `serve` and its adapters; `run-step` resolves the same name with the command `run-step` and takes no lock
- [x] T021 [US2] Give `apps/runner/src/app/serve.ts` and `run-step.ts` the owner; update `test/app/harness.ts` and the app tests
- [x] T022 [US2] In `apps/runner/test/integration/serve.e2e.test.ts`: a second `serve` with the same name exits 2 and removes nothing (SC-004); a `serve` whose name lock file is a link exits 2; a `serve` killed with SIGKILL right after `run.container-started`, whose container carries its name and instance as labels, and restarted with the same name removes the container and folder before its first claim, and with `attemptLimit: 1` the expired attempt's fact names the first instance as holder; the configuration names an empty credentials folder, so no request can be paid whatever the kill's timing, and a short `leaseSeconds` with `renewSeconds` below half of it, so the lease runs out within seconds

## Phase 5: User Story 3 - A run shows its Runner where people look (P2)

**Goal**: Every run container carries the owner's labels.

**Independent Test**: `container-spec.test.ts` and the Containers contract suite's options check.

- [x] T023 [US3] Build the labels from the owner in `apps/runner/src/domain/container-spec.ts`; update `test/domain/container-spec.test.ts`
- [x] T024 [US3] Give every integration and end-to-end test a unique Runner name and filter leak checks by it in `apps/runner/test/integration/setup.ts`, `serve.e2e.test.ts` and `run-step.e2e.test.ts` (FR-015); `run-step` with an invalid `name` exits 2

## Phase 6: Polish and cross-cutting

- [x] T025 [P] Update `docs/architecture/runner.md`: identity and `name` in the configuration, labels, `runner.json` in the folder layout, `serve`'s start, exit code 2 for a taken name, "Nothing stays behind" with cleanup at start; that each Runner's name is unique, and that the operator removes by hand what a renamed Runner, a killed `run-step` or a Runner without names left
- [x] T026 [P] Update `docs/architecture/communication.md` (claims record the claimer; the actor of a Runner's facts; `run.attempt-ended` names the holder) and `docs/architecture/overview.md` where it says who writes what
- [x] T027 [P] Update `docs/status/build.md`: identity and cleanup built; sign of life still in the Foundation; known gaps
- [x] T028 [P] Update `apps/runner/AGENTS.md` and `packages/work-queue/AGENTS.md`
- [x] T029 Run `bun run check:fast`, then the integration tests one at a time
- [x] T030 Prove CI-001 to CI-003: break each behavior as plan.md says, see its test fail, restore; record the output in `specs/006-runner-identity/invariant-proofs.md`
- [x] T031 `/speckit.converge`
- [x] T032 Code review after converge (`quatilo-review`)
- [x] T033 Build the site and review screenshots of every changed page (browser pool)
- [x] T034 `bun run feature:sync` if `main` moved; full `bun run check` with the development database, `DATABASE_URL` and `RUNNER_TEST_AI_CREDENTIALS`; open the pull request with the staging `alter table` and the one-time manual removal of old staging containers as steps for the maintainer, and comment the summary. Done in PR #33.

## Dependencies

- Phase 2 blocks everything. US1's queue tasks (T005 to T008) come before T011 and T012. US2's ports (T013 to T016) come before T017 to T022. T023 comes before T019 and T022, which need the labels. Docs (T025 to T028) after the code they describe.

## Parallel examples

- T002, T003 and T009 touch different files.
- T013, T015 and T016 are different ports, after T002.
- T025 to T028 are different docs.

## Implementation strategy

US1 first, since it is what Alan asked for and needs no Docker; then US2 and US3 together, since cleanup depends on the labels; docs and proofs last.

## Follow-ups from review

- [ ] T035 [follow-up] needs decision: a name taken from the hostname changes when the hostname does, such as on a laptop, and cleanup then misses the old name's leftovers, at specs/006-runner-identity/research.md:7, raised by claude-agent/sonnet (artifact review, round 2); setting `name` in the configuration avoids it, and making it required is a design change
- [ ] T036 [follow-up] needs decision: a supervisor that restarts `serve` while the previous process still shuts down gets exit 2 from the name lock and may loop, at specs/006-runner-identity/research.md:13, raised by claude-agent/sonnet (artifact review, round 2); waiting for the lock would be a new mechanism
- [ ] T037 [follow-up] needs decision: a run folder left without `runner.json` after a crash in the one-write window is never cleaned automatically, at specs/006-runner-identity/research.md:36, raised by claude-agent/sonnet and openai/gpt-6.1-sol (artifact review, round 2); the spec now says the operator removes it
- [ ] T038 [follow-up] needs decision: retry a leftover container's removal once at start before keeping its folder, at apps/runner/src/app/clean-up.ts, raised by claude-agent/sonnet (code review, round 1); a new retry mechanism beyond the spec
- [ ] T039 [follow-up] needs decision: hold the name lock in a folder only this user can write, or check `/tmp`'s ownership, at apps/runner/src/main.ts, raised by claude-agent/sonnet (code review, round 1); a design change of where the lock lives
